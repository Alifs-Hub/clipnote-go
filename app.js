// Clipnote Go — offline capture companion for Clipnote.
{
const PURPOSES = ["Recipe","Finance","Fitness","Health","Tech","Career","Education","Business","Travel","Fashion","Beauty","Product","Shopping","News","Quote","Motivation","Humor","Event","Other"];
const $ = id => document.getElementById(id);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmtDate = t => new Date(t).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
const safeUrl = u => /^https:\/\//i.test(u || "") ? u : "";
const uid = p => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const SET = "clipnote-go.settings";
let settings = { hindi: false };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SET) || "{}")); } catch {}
let notes = [], files = [], filter = "All", openId = null, busy = false;
const urls = new Map();

function toast(t) { const e = $("toast"); e.textContent = t; e.hidden = false; clearTimeout(toast.t); toast.t = setTimeout(() => e.hidden = true, 2800); }
async function mediaUrl(id) {
  if (urls.has(id)) return urls.get(id);
  const m = await IDB.get("media", id); if (!m) return "";
  const u = URL.createObjectURL(m.blob); urls.set(id, u); return u;
}
async function load() { notes = (await IDB.all("notes")).sort((a, b) => b.created - a.created); }
async function save(n) { n.updated = Date.now(); await IDB.put("notes", n); const i = notes.findIndex(x => x.id === n.id); if (i < 0) notes.unshift(n); else notes[i] = n; render(); }

/* ---------- capture ---------- */
function drawThumbs() {
  $("thumbs").innerHTML = files.map((f, i) => `<div class="th">${f.type.startsWith("video") ? `<video src="${f._u}" muted></video>` : `<img src="${f._u}" alt="">`}<button type="button" data-rm="${i}" aria-label="Remove">×</button></div>`).join("");
  $("go").disabled = busy || (!files.length && !$("link").value.trim());
}
function addFiles(list) { for (const f of list) { if (!/^(image|video)\//.test(f.type)) continue; f._u = URL.createObjectURL(f); files.push(f); } drawThumbs(); }
$("file").addEventListener("change", e => { addFiles(e.target.files); e.target.value = ""; });
$("thumbs").addEventListener("click", e => { const i = e.target.dataset.rm; if (i != null) { URL.revokeObjectURL(files[i]._u); files.splice(+i, 1); drawThumbs(); } });
$("link").addEventListener("input", drawThumbs);

function progress(p, t) { $("prog").hidden = p == null; if (p != null) { $("progBar").style.width = Math.round(p * 100) + "%"; if (t) $("progTxt").textContent = t; } }

async function capture({ files: fs, link, hint, merge, source }) {
  link = safeUrl(link) ? link : "";
  const groups = fs.length ? (merge ? [fs] : fs.map(f => [f])) : [[]];
  const made = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const frames = []; let kind = "image", duration = 0;
    progress(0, "Preparing…");
    for (const f of g) {
      if (f.type.startsWith("video")) { kind = "video"; const v = await Extract.videoFrames(f); duration = v.duration; frames.push(...v.frames); }
      else frames.push(...await Extract.imageFrames(f));
    }
    let lines = [];
    if (frames.length) {
      progress(0, "Loading text reader…");
      const w = await Extract.getWorker(settings.hindi ? "eng+hin" : "eng", p => progress((lines.length ? .5 : 0) + p / frames.length, `Reading text… ${groups.length > 1 ? `note ${gi + 1} of ${groups.length}` : ""}`));
      for (let i = 0; i < frames.length; i++) {
        progress(i / frames.length, `Reading text${frames.length > 1 ? ` (${i + 1} of ${frames.length})` : ""}…`);
        const r = await w.recognize(frames[i].ocr, {}, { blocks: true, text: true });
        const seen = new Set(lines.map(l => l.text));
        for (const l of Extract.lineInfo(r.data)) if (!seen.has(l.text)) lines.push({ ...l, y: l.y + i * 1e5 });
      }
    }
    const gs = Extract.guess(lines, link, hint);
    const media = [];
    for (const f of frames.slice(0, 6)) { const id = uid("m"); await IDB.put("media", { id, blob: f.keep }); media.push(id); }
    const now = Date.now();
    const site = gs.author.platform || (link ? new URL(link).hostname.replace(/^www\./, "") : "");
    const n = {
      id: uid("go-"), created: now, kind, duration, media, link, hint, source: source || "app",
      title: gs.title || (site ? `${site} ${kind === "video" ? "clip" : /\/reels?\//.test(link) ? "reel" : "post"} saved ${fmtDate(now)}` : `${kind === "video" ? "Clip" : "Screenshot"} saved ${fmtDate(now)}`),
      author: gs.author, purpose: gs.purpose, summary: gs.summary, actionItems: gs.actionItems,
      extractedText: gs.extractedText, mentions: gs.mentions, mine: "", sent: false
    };
    await save(n); made.push(n);
  }
  progress(null);
  return made;
}

$("capForm").addEventListener("submit", async e => {
  e.preventDefault(); if (busy) return;
  const link = $("link").value.trim();
  if (!files.length && !link) return;
  busy = true; $("go").disabled = true; $("go").textContent = "Saving…";
  try {
    const made = await capture({ files: files.slice(), link, hint: $("hint").value.trim(), merge: $("merge").checked });
    files.forEach(f => URL.revokeObjectURL(f._u)); files = []; $("link").value = ""; $("hint").value = "";
    toast(made.length > 1 ? `${made.length} notes saved` : "Note saved");
    if (made.length === 1 && !made[0].media.length) toast("Saved. Add a screenshot too, so Claude can read the post later.");
  } catch (err) { progress(null); toast(err.message || "Couldn't read that file"); }
  busy = false; $("go").textContent = "Save note"; drawThumbs();
});

/* ---------- shared from other apps ---------- */
async function takeInbox() {
  const items = await IDB.all("inbox").catch(() => []);
  for (const it of items.sort((a, b) => a.at - b.at)) {
    await IDB.del("inbox", it.id);
    const link = it.url || (it.text.match(/https:\/\/\S+/) || [""])[0];
    const hint = it.text.replace(link, "").replace(/\s+/g, " ").trim().slice(0, 120);
    const fs = it.files.map(f => new File([f.blob], f.name || "shared", { type: f.type || f.blob.type }));
    try {
      busy = true;
      const made = await capture({ files: fs, link, hint: it.title && it.title !== hint ? [it.title, hint].filter(Boolean).join(" — ") : hint, merge: true, source: "share" });
      toast(fs.length ? "Saved from share" : "Link saved. Add a screenshot so Claude can read it.");
      if (made[0] && !fs.length) openNote(made[0].id);
    } catch (err) { toast(err.message || "Couldn't read the shared item"); }
    busy = false; drawThumbs();
  }
  if (location.search) history.replaceState(null, "", location.pathname);
}

/* ---------- list ---------- */
const hay = n => [n.title, n.author?.handle, n.purpose, n.summary, n.extractedText, n.mine, n.hint, n.link].join(" ").toLowerCase();
function view() {
  const q = $("q").value.trim().toLowerCase();
  return notes.filter(n => (filter === "All" || (filter === "Not sent" ? !n.sent : n.purpose === filter)) && (!q || hay(n).includes(q)));
}
async function render() {
  const unsent = notes.filter(n => !n.sent).length;
  $("send").hidden = !unsent;
  $("sendCount").textContent = `${unsent} note${unsent === 1 ? "" : "s"} ready for Claude`;
  $("count").textContent = notes.length ? notes.length + " on this phone" : "";
  const counts = {}; notes.forEach(n => counts[n.purpose] = (counts[n.purpose] || 0) + 1);
  const list = ["All", ...(unsent && unsent < notes.length ? ["Not sent"] : []), ...Object.keys(counts).sort((a, b) => counts[b] - counts[a])];
  if (!list.includes(filter)) filter = "All";
  $("chips").innerHTML = notes.length ? list.map(p => `<button class="chip" type="button" data-f="${esc(p)}" aria-pressed="${p === filter}">${esc(p)}</button>`).join("") : "";
  const v = view();
  if (!notes.length) { $("notes").innerHTML = `<div class="empty"><b>No notes yet</b>In Instagram, tap Share on a post and pick Clipnote Go. Or add a screenshot above. Everything stays on this phone until you send it to Clipnote.</div>`; return; }
  const thumbs = await Promise.all(v.map(n => n.media[0] ? mediaUrl(n.media[0]) : ""));
  $("notes").innerHTML = v.length ? v.map((n, i) => `<button class="card" type="button" data-open="${esc(n.id)}">${thumbs[i] ? `<img class="im" src="${esc(thumbs[i])}" alt="">` : `<span class="im"></span>`}
    <span><b>${esc(n.title)}</b><span class="meta">${n.author?.handle ? `<span class="au">${esc(n.author.handle)}</span>` : ""}<span class="p">${esc(n.purpose)}</span><span>${esc(fmtDate(n.created))}</span>${n.sent ? `<span class="sent">Sent ✓</span>` : ""}</span></span></button>`).join("") : `<p class="note">No notes match.</p>`;
}
$("q").addEventListener("input", render);
$("chips").addEventListener("click", e => { const b = e.target.closest("[data-f]"); if (b) { filter = b.dataset.f; render(); } });
$("notes").addEventListener("click", e => { const b = e.target.closest("[data-open]"); if (b) openNote(b.dataset.open); });

/* ---------- detail ---------- */
$("dPurpose").innerHTML = PURPOSES.map(p => `<option>${p}</option>`).join("");
const cur = () => notes.find(n => n.id === openId);
async function openNote(id) {
  const n = notes.find(x => x.id === id); if (!n) return; openId = id;
  const imgs = await Promise.all(n.media.map(mediaUrl));
  $("dGal").innerHTML = imgs.filter(Boolean).map((u, i) => `<img src="${esc(u)}" alt="Image ${i + 1}">`).join("");
  $("dState").textContent = n.sent ? `Sent to Clipnote on ${fmtDate(n.sentAt)}.` : !n.media.length ? "No screenshot yet. Claude can't open links, so add a screenshot in a new note if you want it read." : "Quick read on this phone. Send it to Clipnote for Claude's full summary.";
  $("dTitle").value = n.title;
  $("dDate").textContent = `Saved ${fmtDate(n.created)}${n.author?.platform ? " · " + n.author.platform : ""}`;
  $("dAuthor").value = n.author?.handle || "";
  $("dPurpose").value = PURPOSES.includes(n.purpose) ? n.purpose : "Other";
  $("dSum").innerHTML = n.summary ? `<h4>From the post</h4><p>${esc(n.summary)}</p>` : "";
  $("dActs").innerHTML = n.actionItems?.length ? `<h4>To do</h4><ul>${n.actionItems.map(a => `<li>${esc(a)}</li>`).join("")}</ul>` : "";
  const L = safeUrl(n.link); $("dSrc").innerHTML = L ? `Source: <a href="${esc(L)}" target="_blank" rel="noopener">${esc(L)}</a>` : "";
  $("dMine").value = n.mine || "";
  $("dRaw").textContent = n.extractedText || "No text found.";
  $("dDel").textContent = "Delete note";
  $("dlg").showModal(); $("dClose").focus();
}
$("dClose").addEventListener("click", () => $("dlg").close());
$("dlg").addEventListener("close", () => { if (!$("dlg").open) openId = null; });
async function edit(fn) { const n = cur(); if (n) { fn(n); await save(n); } }
$("dTitle").addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); e.target.blur(); } });
$("dTitle").addEventListener("change", e => edit(n => n.title = e.target.value.trim() || n.title));
$("dAuthor").addEventListener("change", e => edit(n => { const v = e.target.value.trim().replace(/\s+/g, ""); n.author = { ...n.author, handle: v ? (v.startsWith("@") ? v : "@" + v) : "" }; }));
$("dPurpose").addEventListener("change", e => edit(n => n.purpose = e.target.value));
$("dMine").addEventListener("change", e => edit(n => n.mine = e.target.value));
$("dDel").addEventListener("click", async e => {
  const n = cur(); if (!n) return;
  if (e.target.textContent === "Delete note") { e.target.textContent = "Tap again to delete"; return; }
  $("dlg").close();
  for (const m of n.media) { await IDB.del("media", m); if (urls.has(m)) { URL.revokeObjectURL(urls.get(m)); urls.delete(m); } }
  await IDB.del("notes", n.id); notes = notes.filter(x => x.id !== n.id); render(); toast("Note deleted");
});
function asText(n) {
  const L = [`${n.title} — ${fmtDate(n.created)}`, ""];
  if (n.author?.handle) L.push(`By ${n.author.handle}${n.author.platform ? " (" + n.author.platform + ")" : ""}`);
  L.push("Purpose: " + n.purpose);
  if (n.summary) L.push("", n.summary);
  if (n.actionItems?.length) L.push("", "To do:", ...n.actionItems.map(a => "☐ " + a));
  if (n.mine) L.push("", "My notes: " + n.mine);
  if (n.link) L.push("", "Source: " + n.link);
  return L.join("\n");
}
$("dKeep").addEventListener("click", async () => {
  const n = cur(); if (!n) return;
  const data = { title: n.title, text: asText(n) };
  try {
    const m = n.media[0] && await IDB.get("media", n.media[0]);
    if (m) { const f = new File([m.blob], "clipnote.jpg", { type: "image/jpeg" }); if (navigator.canShare?.({ files: [f], text: data.text })) data.files = [f]; }
    if (!navigator.share) throw new Error("no share");
    await navigator.share(data);
  } catch (err) {
    if (err?.name === "AbortError") return;
    try { await navigator.clipboard.writeText(data.text); toast("Copied. Open Google Keep and paste into a new note."); } catch { toast("Sharing isn't available here"); }
  }
});
$("dCopy").addEventListener("click", async () => { const n = cur(); if (!n) return; try { await navigator.clipboard.writeText(asText(n)); toast("Copied"); } catch { toast("Copy was blocked"); } });

/* ---------- send to Clipnote ---------- */
const dataUrl = b => new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
const localDay = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
let bundle = null;
async function buildBundle() {
  const list = notes.filter(n => !n.sent);
  const out = [];
  for (const n of list) {
    const mediaData = [];
    for (const m of n.media) { const r = await IDB.get("media", m); if (r) mediaData.push(await dataUrl(r.blob)); }
    out.push({
      id: n.id, created: n.created, kind: n.kind, duration: n.duration, title: n.title, author: n.author, purpose: n.purpose,
      summary: n.summary, keyPoints: [], actionItems: n.actionItems, extractedText: n.extractedText, mentions: n.mentions,
      link: n.link, hint: n.hint, mine: n.mine, tags: [], status: mediaData.length ? "pending" : "done", mediaData, source: "clipnote-go"
    });
  }
  const json = JSON.stringify({ app: "clipnote", version: 1, source: "clipnote-go", exported: Date.now(), notes: out, digests: [] });
  return { ids: list.map(n => n.id), file: new File([json], `clipnote-go-${localDay()}.json`, { type: "application/json" }) };
}
async function markSent() {
  if (!$("sendMark").checked || !bundle) return;
  const at = Date.now();
  for (const id of bundle.ids) { const n = notes.find(x => x.id === id); if (n) { n.sent = true; n.sentAt = at; await IDB.put("notes", n); } }
  render();
}
$("openSend").addEventListener("click", async () => {
  $("sendWhat").textContent = "Packing your notes…"; $("sendDlg").showModal();
  bundle = await buildBundle();
  const mb = (bundle.file.size / 1048576).toFixed(1);
  $("sendWhat").textContent = `${bundle.ids.length} note${bundle.ids.length === 1 ? "" : "s"} with their images, ${mb} MB. Save it to Files or Google Drive.`;
  const a = $("sendDl"); if (a.href) URL.revokeObjectURL(a.href); a.href = URL.createObjectURL(bundle.file); a.download = bundle.file.name;
  $("sendShare").hidden = !(navigator.canShare && navigator.canShare({ files: [bundle.file] }));
});
$("sendShare").addEventListener("click", async () => {
  try { await navigator.share({ files: [bundle.file], title: bundle.file.name }); await markSent(); toast("File shared"); }
  catch (err) { if (err?.name !== "AbortError") toast("Sharing failed. Use Download file instead."); }
});
$("sendDl").addEventListener("click", () => setTimeout(markSent, 300));
$("sendClose").addEventListener("click", () => $("sendDlg").close());

/* ---------- settings, install, network ---------- */
$("openSet").addEventListener("click", () => { $("sHindi").checked = settings.hindi; $("sStatus").textContent = ""; $("setDlg").showModal(); });
$("setClose").addEventListener("click", () => $("setDlg").close());
$("sHindi").addEventListener("change", e => { settings.hindi = e.target.checked; try { localStorage.setItem(SET, JSON.stringify(settings)); } catch {} });
$("sClearSent").addEventListener("click", async () => {
  const sent = notes.filter(n => n.sent);
  if (!sent.length) { $("sStatus").textContent = "No sent notes to delete."; return; }
  for (const n of sent) { for (const m of n.media) await IDB.del("media", m); await IDB.del("notes", n.id); }
  notes = notes.filter(n => !n.sent); render(); $("sStatus").textContent = `Deleted ${sent.length} sent note${sent.length === 1 ? "" : "s"} from this phone.`;
});
let installEvt = null;
addEventListener("beforeinstallprompt", e => { e.preventDefault(); installEvt = e; $("install").hidden = false; });
$("install").addEventListener("click", async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $("install").hidden = true; });
function net() { const on = navigator.onLine; $("net").textContent = on ? "Online" : "Offline"; $("net").className = "net" + (on ? " on" : ""); }
addEventListener("online", net); addEventListener("offline", net); net();

/* ---------- iPhone ---------- */
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const SC_BASE = new URL("./?link=", location.href).href;
$("scUrl").textContent = SC_BASE;
$("scCopy").addEventListener("click", async () => { try { await navigator.clipboard.writeText(SC_BASE); toast("Address copied"); } catch { toast("Copy was blocked. Select the address and copy it."); } });
if (isIOS) {
  document.querySelector(".lead").textContent = "Add screenshots or screen recordings here. Text is read on your phone, even offline.";
  document.querySelector("main").prepend($("ios"));
  if (localStorage.getItem("clipnote-go.iosHidden") !== "1") $("ios").hidden = false;
}
$("iosHide").addEventListener("click", () => { $("ios").hidden = true; try { localStorage.setItem("clipnote-go.iosHidden", "1"); } catch {} });
$("iosShortcut").addEventListener("click", () => { $("setDlg").showModal(); $("shortcutHelp").open = true; });

// Links handed over by the iPhone Shortcut (or any ?link= address).
async function takeParams() {
  const qp = new URLSearchParams(location.search);
  const raw = qp.get("link") || qp.get("text") || "";
  if (!raw) return;
  const link = (raw.match(/https:\/\/\S+/) || [""])[0];
  const hint = (qp.get("note") || raw.replace(link, "")).replace(/\s+/g, " ").trim().slice(0, 120);
  history.replaceState(null, "", location.pathname);
  if (link && notes.some(n => n.link === link && Date.now() - n.created < 5 * 60e3)) return toast("Already saved");
  busy = true;
  try { const made = await capture({ files: [], link, hint, merge: true, source: "shortcut" }); toast("Link saved. Add a screenshot so Claude can read it."); if (made[0]) openNote(made[0].id); }
  catch { toast("Couldn't save that link"); }
  busy = false; drawThumbs();
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js").catch(() => {});
load().then(render).then(takeParams).then(takeInbox);
}
