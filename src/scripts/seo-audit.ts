// Free SEO audit form in the homepage hero, in two steps:
//   1. Website + "Get my free audit": the audit starts right away.
//   2. Email + "Get my report": the report downloads once the email is in and
//      the audit is done (whichever comes last), and the lead is emailed to me.
// The Worker finds the sitemap and checks pages in batches; this script shows
// progress and builds the issue list and the .xlsx report in the browser.

import type { AuditReport } from "../lib/seo-audit/report";
import type { AuditErrorResponse, AuditPagesResponse, AuditStartResponse, PageData } from "../lib/seo-audit/types";
import { isValidEmail, normalizeSiteInput } from "../lib/seo-audit/url";

// Matches the Worker's per-request limit (3 pages keeps it inside its CPU budget);
// two batches run at once unless the site needs a slower pace.
const BATCH_SIZE = 3;
const PARALLEL_BATCHES = 2;
// When a site pushes back (429/503): one batch at a time, this gap between pages, a pause
// before carrying on, and stop after this many fully refused batches in a row.
const POLITE_GAP_MS = 2500;
const PUSHBACK_PAUSE_MS = 8000;
const MAX_REFUSED_BATCHES = 2;
const REFUSED_STATUSES = new Set([429, 503]);
const TOKEN_WAIT_MS = 20_000;
const TICK_WAIT_MS = 180_000;
const TURNSTILE_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
const CONTACT = { name: "Hey Genyl", website: "https://heygenyl.com" };

interface TurnstileApi {
	render(container: HTMLElement, options: Record<string, unknown>): string;
	reset(widgetId?: string): void;
}

declare global {
	interface Window {
		turnstile?: TurnstileApi;
		gtag?: (...args: unknown[]) => void;
	}
}

type Json = AuditStartResponse | AuditPagesResponse | AuditErrorResponse;
type Step = "site" | "email" | "done";

let turnstileLoader: Promise<TurnstileApi> | null = null;

function loadTurnstile(): Promise<TurnstileApi> {
	if (window.turnstile) return Promise.resolve(window.turnstile);
	turnstileLoader ??= new Promise<TurnstileApi>((resolve, reject) => {
		const script = document.createElement("script");
		script.src = TURNSTILE_SRC;
		script.async = true;
		script.onload = () => (window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile missing")));
		script.onerror = () => {
			turnstileLoader = null;
			reject(new Error("Turnstile failed to load"));
		};
		document.head.append(script);
	});
	return turnstileLoader;
}

/** A failed run: the message is shown to the visitor, the code only goes to analytics. */
class AuditFailure extends Error {
	constructor(
		message: string,
		readonly code = "client",
	) {
		super(message);
	}
}

/**
 * Funnel events for Google Analytics, so drop-off between the steps is visible. GA only
 * loads once a visitor accepts cookies; the website and email are never sent with these.
 */
const track = (name: string, params: Record<string, string | number> = {}) => window.gtag?.("event", name, params);

async function postJson(url: string, body: unknown): Promise<Json> {
	let response: Response;
	try {
		response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
	} catch {
		throw new AuditFailure("Couldn't reach the audit service. Check your connection and try again.", "network");
	}
	try {
		return (await response.json()) as Json;
	} catch {
		throw new AuditFailure("The audit service had a problem. Please try again in a minute.", "service");
	}
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** A page skipped because the site was refusing requests (same shape the Worker uses). */
const notCheckedPage = (url: string): PageData => ({
	url,
	status: 429,
	error: "Not checked: the site asked us to slow down.",
	redirectTo: null,
	contentType: "",
	ms: 0,
	bytes: 0,
	truncated: false,
	xRobotsTag: null,
	html: null,
});

const failedPage = (url: string, error: string): PageData => ({
	url,
	status: 0,
	error,
	redirectTo: null,
	contentType: "",
	ms: 0,
	bytes: 0,
	truncated: false,
	xRobotsTag: null,
	html: null,
});

/** One audit run. Superseded runs keep going quietly but their results are ignored. */
interface Job {
	id: number;
	host: string;
	report: AuditReport | null;
	/** The finished .xlsx, built as soon as the run ends. */
	file: { bytes: Uint8Array; name: string } | null;
	error: string | null;
	pagesFound: number | null;
	done: Promise<void>;
}

export function initSeoAudit(form: HTMLFormElement): void {
	const endpoint = (form.dataset.endpoint ?? "/api/seo-audit").replace(/\/$/, "");
	const siteKey = form.dataset.sitekey ?? "";
	// Empty in local dev, so test runs never email real leads.
	const leadEmail = form.dataset.leadEmail ?? "";
	const contactEmail = form.dataset.contactEmail ?? leadEmail;

	const websiteInput = form.querySelector<HTMLInputElement>("[name=website]");
	const emailInput = form.querySelector<HTMLInputElement>("[name=email]");
	const submit = form.querySelector<HTMLButtonElement>("[type=submit]");
	const submitLabel = submit?.querySelector<HTMLElement>(".button-cta > span");
	const widgetBox = form.querySelector<HTMLElement>("[data-turnstile]");
	const status = form.querySelector<HTMLElement>("[data-status]");
	const statusText = form.querySelector<HTMLElement>("[data-status-text]");
	const bar = form.querySelector<HTMLElement>("[data-progress]");
	const download = form.querySelector<HTMLAnchorElement>("[data-download]");
	const back = form.querySelector<HTMLButtonElement>("[data-back]");
	if (!websiteInput || !emailInput || !submit || !submitLabel || !widgetBox || !status || !statusText || !bar || !download || !back) return;

	let step: Step = "site";
	let job: Job | null = null;
	let jobCounter = 0;
	let email: string | null = null;
	let widgetId: string | null = null;
	let token: string | null = null;
	let tokenWaiters: Array<(value: string) => void> = [];
	let downloadUrl: string | null = null;

	// --- UI ---

	const setStatus = (text: string, state: "running" | "ready" | "done" | "error", progress?: number) => {
		status.hidden = false;
		status.dataset.state = state;
		statusText.textContent = text;
		statusText.setAttribute("role", state === "error" ? "alert" : "status");
		bar.style.setProperty("--progress", String(progress ?? (state === "running" ? 0 : 1)));
		bar.toggleAttribute("data-indeterminate", state === "running" && progress === undefined);
	};

	const showStep = (next: Step) => {
		step = next;
		form.dataset.step = next;
		const onSite = next === "site";
		websiteInput.hidden = !onSite;
		emailInput.hidden = onSite;
		emailInput.disabled = next === "done";
		websiteInput.disabled = false;
		submit.disabled = next === "done";
		submit.hidden = next === "done";
		submitLabel.textContent = onSite ? "Get my free audit" : "Get my report";
		back.hidden = onSite;
		back.textContent = next === "done" ? "Audit another site" : "Change website";
		if (onSite) {
			download.hidden = true;
			websiteInput.focus();
		} else if (next === "email") {
			emailInput.focus();
		}
	};

	// --- Turnstile (security check) ---
	// Shown after "Get my free audit" is clicked; the scan only starts once it's passed.
	// Each token is used once, so the next audit runs a fresh check.

	let tokenUsed = false;

	const ensureWidget = async () => {
		if (!siteKey) return;
		const turnstile = await loadTurnstile();
		widgetBox.hidden = false;
		if (widgetId !== null) {
			if (tokenUsed) {
				tokenUsed = false;
				turnstile.reset(widgetId);
			}
			return;
		}
		widgetId = turnstile.render(widgetBox, {
			sitekey: siteKey,
			theme: "dark",
			appearance: "always",
			size: "flexible",
			action: "seo-audit",
			callback: (value: string) => {
				token = value;
				const waiters = tokenWaiters;
				tokenWaiters = [];
				for (const resolve of waiters) resolve(value);
			},
			"expired-callback": () => {
				token = null;
			},
			// Cloudflare's code says why (110200 = this domain isn't allowed on the widget).
			"error-callback": (code?: string) => {
				token = null;
				track("seo_audit_captcha_error", { code: String(code ?? "unknown") });
			},
			// Cloudflare wants a human click ("Verify you are human"): wait for it.
			"before-interactive-callback": () => {
				needsTick = true;
				onNeedsTick?.();
			},
			"after-interactive-callback": () => {
				needsTick = false;
			},
		});
	};

	let needsTick = false;
	let onNeedsTick: (() => void) | null = null;

	/** A Turnstile token. Waits 20 s for the invisible check, or 3 min once the visitor has to tick the box. */
	const getToken = async (whenTickNeeded: () => void): Promise<string> => {
		if (!siteKey) throw new AuditFailure("The audit tool isn't set up yet. Please email me instead.", "not_configured");
		try {
			await ensureWidget();
		} catch {
			throw new AuditFailure("The security check couldn't load. Turn off content blockers for this site and try again.", "captcha_blocked");
		}
		if (token) return token;
		return new Promise<string>((resolve, reject) => {
			const fail = () => reject(new AuditFailure("Please tick the security check box, then try again.", "captcha_timeout"));
			let timer = setTimeout(fail, needsTick ? TICK_WAIT_MS : TOKEN_WAIT_MS);
			const tickNeeded = () => {
				clearTimeout(timer);
				timer = setTimeout(fail, TICK_WAIT_MS);
				whenTickNeeded();
			};
			onNeedsTick = tickNeeded;
			if (needsTick) whenTickNeeded();
			tokenWaiters.push((value) => {
				clearTimeout(timer);
				onNeedsTick = null;
				resolve(value);
			});
		});
	};

	const useUpToken = () => {
		token = null;
		tokenUsed = true;
		widgetBox.hidden = true;
	};

	// Download the security check's script as soon as someone shows interest in the form
	// (it's only shown once they click the button).
	const warmUp = () => void loadTurnstile().catch(() => undefined);
	form.addEventListener("focusin", warmUp, { once: true });
	form.addEventListener("pointerenter", warmUp, { once: true });

	// --- Lead email (FormSubmit, same as the contact form) ---

	const sendLead = (fields: Record<string, string | number>) => {
		if (!leadEmail) {
			console.info("[seo-audit] lead (not sent in dev):", fields);
			return;
		}
		fetch(`https://formsubmit.co/ajax/${leadEmail}`, {
			method: "POST",
			headers: { "Content-Type": "application/json", Accept: "application/json" },
			body: JSON.stringify({ _subject: `Free SEO audit: ${fields.website}`, _template: "table", ...fields }),
			keepalive: true,
		}).catch(() => undefined);
	};

	let leadSent = false;
	const leadFor = (current: Job, result: string): Record<string, string | number> => {
		const fields: Record<string, string | number> = { website: current.host, email: email ?? "", result };
		if (current.pagesFound !== null) fields.pages_found = current.pagesFound;
		if (current.report) {
			fields.pages_checked = current.report.pages.length;
			fields.high = current.report.counts.High;
			fields.medium = current.report.counts.Medium;
			fields.low = current.report.counts.Low;
		}
		return fields;
	};

	window.addEventListener("pagehide", () => {
		// Only runs that passed the security check (they have a page count) count as leads.
		if (job && email && !leadSent && job.pagesFound !== null) {
			leadSent = true;
			sendLead(leadFor(job, "Left the page before the audit finished"));
		}
	});

	// --- Audit run ---

	/**
	 * Checks pages in batches; results keep the input order. Two batches run at once unless
	 * the site needs a pace (`paceMs` from /start). If the site pushes back (429/503), it
	 * slows to one batch at a time with a longer gap, pauses, and gives up after
	 * MAX_REFUSED_BATCHES fully refused batches in a row (more requests would only extend
	 * the block); the rest come back as "not checked".
	 */
	const checkPages = async (
		session: string,
		urls: string[],
		keyOf: Map<string, string>,
		paceMs: number,
		onProgress: (done: number, slow: boolean) => void,
	) => {
		const batches: string[][] = [];
		for (let i = 0; i < urls.length; i += BATCH_SIZE) batches.push(urls.slice(i, i + BATCH_SIZE));
		const results: PageData[][] = new Array<PageData[]>(batches.length);
		const state = { next: 0, done: 0, slow: paceMs > 0, gapMs: paceMs, refusedInARow: 0, stopped: false };

		const send = (batch: string[]) =>
			postJson(`${endpoint}/pages`, { session, urls: batch, keys: batch.map((url) => keyOf.get(url) ?? ""), gapMs: state.gapMs }).catch(() => null);

		/** One /pages call with a single retry; failed batches come back as failed pages. */
		const fetchBatch = async (batch: string[]): Promise<PageData[]> => {
			let data = await send(batch);
			if (!data || !data.ok) {
				if (data && !data.ok && data.code === "expired") throw new AuditFailure(data.error, data.code);
				await sleep(1500);
				data = await send(batch);
			}
			return data && data.ok && "pages" in data ? data.pages : batch.map((url) => failedPage(url, "Our checker had a problem with this page."));
		};

		/** Adjusts the pace after each batch: slow down on push-back, give up if it persists. */
		const pace = async (pages: PageData[]) => {
			const refused = pages.filter((page) => REFUSED_STATUSES.has(page.status)).length;
			if (!refused) {
				state.refusedInARow = 0;
				if (state.slow) await sleep(state.gapMs);
				return;
			}
			state.slow = true;
			state.gapMs = Math.max(state.gapMs, POLITE_GAP_MS);
			state.refusedInARow = refused === pages.length ? state.refusedInARow + 1 : 0;
			if (state.refusedInARow >= MAX_REFUSED_BATCHES) state.stopped = true;
			else await sleep(PUSHBACK_PAUSE_MS);
		};

		const lane = async (laneIndex: number) => {
			while (state.next < batches.length) {
				if (state.slow && laneIndex > 0) return; // one lane once the site needs a slower pace
				const index = state.next++;
				const batch = batches[index] ?? [];
				if (state.stopped) {
					results[index] = batch.map(notCheckedPage);
				} else {
					results[index] = await fetchBatch(batch);
					await pace(results[index] ?? []);
				}
				state.done += batch.length;
				onProgress(state.done, state.slow);
			}
		};
		await Promise.all(Array.from({ length: Math.min(PARALLEL_BATCHES, batches.length) }, (_, i) => lane(i)));
		return results.flat();
	};

	/** Shows the run's progress, unless the visitor already moved on to another run. */
	const progress = (current: Job, text: string, value?: number) => {
		if (job !== current || step === "site") return;
		if (email) setStatus(`Thanks! ${text}`, "running", value);
		else setStatus(text, "running", value);
	};

	const runAudit = async (current: Job, site: URL) => {
		progress(current, "Quick check that you’re human, then your audit starts…");
		const turnstileToken = await getToken(() => {
			if (job === current && step !== "site") setStatus("Tick the “Verify you are human” box to start your audit.", "running");
		});

		// The visitor moved on to another site while the check ran: leave the token for that run.
		if (job !== current) return;
		progress(current, `Finding the sitemap for ${site.hostname}…`);
		const start = await postJson(`${endpoint}/start`, { url: site.href, token: turnstileToken });
		useUpToken();
		if (!start.ok) throw new AuditFailure(start.error, start.code);
		if (!("session" in start)) throw new AuditFailure("The audit service had a problem. Please try again.", "service");

		const { session, site: auditSite, urls, keys } = start;
		// A page loaded just before an update can meet a service that answers differently.
		if (!Array.isArray(urls) || !Array.isArray(keys) || keys.length !== urls.length) {
			throw new AuditFailure("The audit tool was just updated. Please refresh this page and try again.", "outdated");
		}
		const keyOf = new Map(urls.map((url, index) => [url, keys[index] ?? ""]));
		current.host = auditSite.host;
		current.pagesFound = auditSite.totalUrls;
		const total = urls.length;
		track("seo_audit_pages_found", { pages: total });
		progress(current, `Checking ${total} pages on ${auditSite.host}…`, 0.04);

		const paceMs = typeof start.paceMs === "number" ? start.paceMs : 0;
		if (paceMs > 0) await sleep(paceMs); // the service just read the sitemap from this site
		const pages = await checkPages(session, urls, keyOf, paceMs, (done, slow) =>
			progress(
				current,
				slow
					? `Checked ${done} of ${total} pages. ${auditSite.host} limits how fast it can be read, so this takes a little longer…`
					: `Checked ${done} of ${total} pages on ${auditSite.host}…`,
				0.04 + (done / total) * 0.94,
			),
		);

		// Report code loads only now, so the homepage doesn't ship it up front.
		const { buildReportXlsx, createReport, reportFileName } = await import("../lib/seo-audit/report");
		const report = createReport(auditSite, pages);
		current.file = { bytes: buildReportXlsx(report, { ...CONTACT, email: contactEmail }), name: reportFileName(report) };
		current.report = report;
		track("seo_audit_ready", { pages_checked: report.pages.length, issues: report.issues.length });
	};

	const startJob = (site: URL) => {
		const current: Job = { id: ++jobCounter, host: site.hostname, report: null, file: null, error: null, pagesFound: null, done: Promise.resolve() };
		job = current;
		leadSent = false;
		current.done = runAudit(current, site).catch((error: unknown) => {
			useUpToken();
			current.error = error instanceof AuditFailure ? error.message : "Something went wrong. Please try again.";
			track("seo_audit_error", { reason: error instanceof AuditFailure ? error.code : "client" });
		});
		void current.done.then(() => settle(current));
	};

	/** Called when the run ends and again when the email comes in; acts once both are ready. */
	const settle = (current: Job) => {
		if (job !== current || step === "site") return;
		if (current.error) {
			// No lead email for runs that never passed the security check (bots, typos).
			if (email && !leadSent && current.pagesFound !== null) {
				leadSent = true;
				sendLead(leadFor(current, `Failed: ${current.error}`));
			}
			showStep("site");
			setStatus(current.error, "error");
			job = null;
			return;
		}
		if (!current.report) return; // still running; progress() keeps the status fresh
		if (!email) {
			setStatus(`Your report for ${current.host} is ready. Enter your email to download it.`, "ready");
			return;
		}
		deliver(current, current.report);
	};

	const deliver = (current: Job, report: AuditReport) => {
		if (!current.file) return;
		const blob = new Blob([current.file.bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
		if (downloadUrl) URL.revokeObjectURL(downloadUrl);
		downloadUrl = URL.createObjectURL(blob);
		download.href = downloadUrl;
		download.download = current.file.name;
		download.hidden = false;
		download.click();

		showStep("done");
		const { High, Medium, Low } = report.counts;
		const skipped = report.pages.filter((page) => page.status === 429).length;
		const checked = report.pages.length - skipped;
		const skippedNote = skipped
			? ` ${skipped} page${skipped > 1 ? "s" : ""} couldn't be checked because ${report.site.host} limits how fast it can be read; try again in about 15 minutes for those.`
			: "";
		setStatus(
			`Done. Checked ${checked} pages on ${report.site.host} and found ${report.issues.length} issues (${High} high, ${Medium} medium, ${Low} low). Your report is downloading.${skippedNote}`,
			"done",
		);
		if (!leadSent) {
			leadSent = true;
			sendLead(leadFor(current, "Report downloaded"));
		}
		window.gtag?.("event", "seo_audit_complete", { pages_checked: report.pages.length, issues: report.issues.length });
	};

	// --- Events ---

	form.addEventListener("submit", (event) => {
		event.preventDefault();

		if (step === "site") {
			const site = normalizeSiteInput(websiteInput.value);
			websiteInput.toggleAttribute("aria-invalid", !site);
			if (!site) {
				setStatus("Enter your website address, like yourwebsite.com.", "error");
				websiteInput.focus();
				return;
			}
			email = null;
			emailInput.removeAttribute("aria-invalid");
			showStep("email");
			setStatus(`Starting your audit of ${site.hostname}…`, "running");
			startJob(site);
			track("seo_audit_start");
			return;
		}

		if (step === "email" && job) {
			const value = emailInput.value.trim();
			const valid = isValidEmail(value);
			emailInput.toggleAttribute("aria-invalid", !valid);
			if (!valid) {
				setStatus("Enter a valid email address to get your report.", "error", 0);
				emailInput.focus();
				return;
			}
			email = value;
			track("seo_audit_email");
			emailInput.disabled = true;
			submit.disabled = true;
			if (!job.report && !job.error) progress(job, "Finishing your audit…");
			settle(job);
		}
	});

	back.addEventListener("click", () => {
		job = null; // the running audit, if any, is ignored from now on
		email = null;
		status.hidden = true;
		widgetBox.hidden = true;
		showStep("site");
	});
}

for (const form of document.querySelectorAll<HTMLFormElement>("form[data-seo-audit]")) initSeoAudit(form);
