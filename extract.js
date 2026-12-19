// Offline extraction: on-device OCR (Tesseract) + simple rules for title, author, purpose, to-dos.
// Claude later replaces these guesses when the notes are sent to Clipnote.
(function (root) {
  const abs = p => new URL(p, location.href).href;
  let worker = null, workerLangs = "";

  async function getWorker(langs, onProgress) {
    if (worker && workerLangs === langs) return worker;
    if (worker) { await worker.terminate(); worker = null; }
    worker = await Tesseract.createWorker(langs.split("+"), 1, {
      workerPath: abs("vendor/worker.min.js"),
      corePath: abs("vendor/core"),
      langPath: abs("lang"),
      gzip: true,
      logger: m => onProgress && m.status === "recognizing text" && onProgress(m.progress)
    });
    // Sparse-text mode: social posts scatter text over images and UI.
    await worker.setParameters({ tessedit_pageseg_mode: "11" });
    workerLangs = langs;
    return worker;
  }

  // Downscale / upscale to a size Tesseract reads well and return a canvas.
  function toCanvas(src, w, h, max) {
    const s = Math.min(max / Math.max(w, h), 2.2);
    const c = document.createElement("canvas");
    c.width = Math.round(w * s); c.height = Math.round(h * s);
    const g = c.getContext("2d");
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }
  const canvasBlob = (c, q = .82) => new Promise(r => c.toBlob(r, "image/jpeg", q));

  async function imageFrames(file) {
    const bmp = await createImageBitmap(file);
    const ocr = toCanvas(bmp, bmp.width, bmp.height, 1800);
    const keep = await canvasBlob(toCanvas(bmp, bmp.width, bmp.height, 1280));
    bmp.close && bmp.close();
    return [{ ocr, keep }];
  }

  async function videoFrames(file, n = 3) {
    const v = document.createElement("video");
    v.muted = true; v.playsInline = true; v.preload = "auto";
    const url = URL.createObjectURL(file); v.src = url;
    await new Promise((ok, no) => { v.onloadeddata = ok; v.onerror = () => no(new Error("This clip's format can't be read. Try an MP4.")); });
    const d = isFinite(v.duration) && v.duration > 0 ? v.duration : 1, out = [];
    for (let i = 0; i < n; i++) {
      v.currentTime = Math.min(d - .05, d * (i + .5) / n);
      await new Promise(r => { v.onseeked = r; setTimeout(r, 3000); });
      out.push({ ocr: toCanvas(v, v.videoWidth, v.videoHeight, 1500), keep: await canvasBlob(toCanvas(v, v.videoWidth, v.videoHeight, 1280)) });
    }
    URL.revokeObjectURL(url);
    return { frames: out, duration: Math.round(d) };
  }

  // ---- rules ----
  const UI = /^(like|likes|liked|reply|replies|comment|comments|share|send|save|saved|follow|following|followers|subscribe|subscribed|views?|see translation|see more|more|audio|original audio|sponsored|suggested for you|reels?|home|search|profile|message|add comment|view all.*|\d+[kmb]?|\d+[smhdw]|\d+ (sec|min|hour|day|week)s? ago|.*\bago|verified|edited|[\d.,\s]+[kmb]?\s*(likes?|views?|comments?|shares?|reposts?|plays?))$/i;
  const PURPOSE = {
    Recipe: "recipe ingredients cup cups tsp tbsp grams minutes bake cook fry boil soak dough batter masala curry chicken paneer dal rice oven stir salt sugar flour chutney",
    Finance: "sip mutual fund invest investing investment stock stocks shares nifty sensex returns portfolio tax loan emi interest credit savings money crore lakh salary budget insurance",
    Fitness: "workout exercise reps sets squat squats pushup pushups plank gym cardio muscle abs core stretch mobility fat loss protein steps",
    Health: "health doctor sleep diet vitamin blood sugar thyroid gut skin hair fall symptoms disease immunity hydration",
    Tech: "ai app apps iphone android laptop software code coding chatgpt claude tool tools feature update gadget",
    Career: "job jobs resume cv interview hiring career linkedin salary skills manager promotion internship",
    Education: "learn learning course study exam students tips guide explained lesson book books",
    Business: "business startup brand marketing sales customers revenue founder growth strategy",
    Travel: "travel trip visit itinerary hotel flight beach mountains places destination budget trip tour",
    Fashion: "outfit outfits style styling dress shirt jeans saree kurta shoes wear look fashion",
    Beauty: "skincare makeup serum sunscreen moisturiser moisturizer lipstick hair care glow",
    Product: "price buy link review unboxing product amazon flipkart deal discount offer launch",
    Quote: "quote life love never always believe dream happiness",
    Motivation: "discipline motivation success habits goals mindset consistency",
    News: "breaking news government announced report election police court",
    Event: "event tickets register venue date join live concert workshop webinar"
  };
  const VERBS = "try add mix soak buy save use avoid start stop follow book apply invest check drink eat make keep set read watch visit download join register sign grind boil bake cook skip switch plan track do don't never always remember".split(" ");

  function lineInfo(data) {
    const lines = [];
    for (const b of data.blocks || []) for (const p of b.paragraphs || []) for (const l of p.lines || []) {
      // Drop avatar/icon noise at the start of a line ("O", "( ]", "oO").
      const ws = (l.words || []).filter(w => /[\p{L}\p{N}@#₹$]/u.test(w.text) && !(w.text.length <= 2 && !/^\d+$/.test(w.text) && w.confidence < 85 && w === l.words[0]));
      const t = (ws.length ? ws.map(w => w.text).join(" ") : (l.text || "")).replace(/\s+/g, " ").trim();
      // Size = median word height, so an avatar or icon in the line doesn't inflate it.
      const hs = ws.map(w => w.bbox.y1 - w.bbox.y0).sort((a, b) => a - b);
      const h = hs.length ? hs[Math.floor(hs.length / 2)] : (l.bbox ? l.bbox.y1 - l.bbox.y0 : 0);
      if (t) lines.push({ text: t, h, conf: l.confidence || 0, y: l.bbox ? l.bbox.y0 : 0 });
    }
    return lines;
  }
  const clean = t => t.replace(/[|_~^`]+/g, " ").replace(/\s+/g, " ").trim();
  const wordy = t => { const w = t.match(/[\p{L}]{2,}/gu) || []; return w.length; };
  const good = l => l.conf > 55 && !UI.test(l.text) && /[\p{L}]{3,}/u.test(l.text) && !/^@/.test(l.text);

  function guess(lines, link, hint) {
    const all = lines.filter(good);
    const text = all.map(l => clean(l.text)).join("\n");
    // Author: most frequent @handle, else a lone username-like line near the top.
    const handles = {};
    for (const l of lines) for (const h of l.text.match(/@[A-Za-z0-9._]{2,30}/g) || []) handles[h.replace(/[.]+$/, "")] = (handles[h.replace(/[.]+$/, "")] || 0) + 1;
    let handle = Object.keys(handles).sort((a, b) => handles[b] - handles[a])[0] || "";
    if (!handle) {
      // Instagram shows the username without "@": in the header (often beside "Follow") and at the start of the caption.
      const names = {}, byY = lines.slice().sort((a, b) => a.y - b.y), topY = byY.slice(0, 4).map(l => l.text);
      for (const l of lines) {
        const toks = l.text.split(" ");
        toks.forEach((tk, i) => {
          if (!/^[a-z0-9][a-z0-9._]{2,29}$/.test(tk) || !/[._\d]/.test(tk) || /^\d+([.,]\d+)?[kmb]?$/.test(tk)) return;
          const w = (i === 0 ? 1 : 0) + (/\bfollow/i.test(l.text) ? 2 : 0) + (topY.includes(l.text) ? 1 : 0);
          if (w) names[tk] = (names[tk] || 0) + w;
        });
      }
      const best = Object.keys(names).sort((a, b) => names[b] - names[a])[0];
      if (best && names[best] >= 2) handle = "@" + best;
    }
    const bare = handle.replace(/^@/, "");
    const body0 = all.map(l => ({ ...l, text: bare && l.text.startsWith(bare + " ") ? l.text.slice(bare.length + 1) : l.text }))
      .filter(l => !(bare && l.text.replace(/\bfollow(ing)?\b/i, "").trim() === bare) && !UI.test(l.text));
    all.length = 0; all.push(...body0);
    // Platform from the link or the screen.
    const L = (link || "").toLowerCase(), T = lines.map(l => l.text).join(" ").toLowerCase();
    const platform = /instagram|instagr\.am/.test(L) ? "Instagram" : /youtu/.test(L) ? "YouTube" : /x\.com|twitter/.test(L) ? "X" : /linkedin/.test(L) ? "LinkedIn" : /facebook|fb\.watch/.test(L) ? "Facebook" : /threads\.net/.test(L) ? "Threads" :
      /reels|original audio|instagram/.test(T) ? "Instagram" : /subscribe|youtube/.test(T) ? "YouTube" : /repost|retweet/.test(T) ? "X" : "";
    // Purpose: keyword score.
    const words = (text + " " + (hint || "")).toLowerCase().match(/[a-z]+/g) || [];
    let purpose = "Other", best = 1;
    for (const [p, kw] of Object.entries(PURPOSE)) {
      const set = new Set(kw.split(" ")); let s = 0;
      for (const w of words) if (set.has(w)) s++;
      if (s > best) { best = s; purpose = p; }
    }
    // Title: the biggest well-read text, joining neighbouring lines of similar size.
    const cand = all.filter(l => wordy(l.text) >= 2 && l.text.length <= 90);
    let title = "";
    if (cand.length) {
      const top = cand.slice().sort((a, b) => b.h - a.h)[0];
      const near = cand.filter(l => Math.abs(l.h - top.h) <= top.h * .18 && Math.abs(l.y - top.y) <= top.h * 3.2).sort((a, b) => a.y - b.y);
      title = clean(near.map(l => l.text).join(" ")).slice(0, 90);
    }
    if (!title && hint) title = hint.slice(0, 80);
    // Summary: first two sentences that aren't the title.
    const body = all.map(l => clean(l.text)).filter(t => !title.includes(t)).join(" ");
    const sents = body.match(/[^.!?]{12,}[.!?]/g) || (body ? [body] : []);
    const summary = sents.slice(0, 2).join(" ").slice(0, 260).trim();
    // To-dos: lines that start with an action verb.
    const pieces = [...all.map(l => clean(l.text)), ...(body.match(/[^.!?]+[.!?]?/g) || [])].map(t => t.trim().replace(/^[\d•\-*.)\s]+/, ""));
    const actionItems = [...new Set(pieces.filter(t => {
      const w = t.toLowerCase().split(" ")[0]; return VERBS.includes(w) && wordy(t) >= 3 && t.length <= 110 && /[.!?]$/.test(t);
    }))].filter((t, i, arr) => !arr.some((o, j) => j !== i && o.length < t.length && t.includes(o))).slice(0, 5);
    const prices = [...new Set((text.match(/(₹|rs\.?|inr|\$)\s?\d[\d,]*(\.\d+)?/gi) || []).map(x => x.trim()))].slice(0, 6);
    return { title, author: { handle, name: "", platform }, purpose, summary, actionItems, extractedText: text, mentions: { prices } };
  }

  root.Extract = { getWorker, imageFrames, videoFrames, lineInfo, guess, canvasBlob };
})(window);
