// Screens: dashboard, survey builder, respondent form, results, billing, login.
(function () {
  "use strict";

  const config = window.APP_CONFIG || {};
  const Store = window.Store;
  const APP_NAME = config.appName || "PollBox";

  const $ = (selector, root = document) => root.querySelector(selector);
  const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
  const app = $("#app");

  // Always pass user text through esc() before putting it into HTML.
  const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const newId = () => Math.random().toString(36).slice(2, 9);
  const hasOptions = (q) => q.type === "single" || q.type === "multi";
  const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
  const money = (n) => `${config.currency || "₹"}${Number(n).toLocaleString("en-IN")}`;
  const baseUrl = () => location.href.split("#")[0];
  const shareLink = (id) => `${baseUrl()}#/s/${id}`;

  const TYPES = {
    single: "Multiple choice (pick one)",
    multi: "Checkboxes (pick many)",
    rating: "Rating (1 to 5)",
    nps: "Net Promoter Score (0 to 10)",
    text: "Open text"
  };
  const LANGS = { en: "English", hi: "हिन्दी", es: "Español", fr: "Français" };
  const UI = {
    en: { submit: "Send response", required: "Please answer this question.", empty: "Answer at least one question.", thanks: "Thank you. Your response is saved.", closed: "This survey is closed.", deadline: "The deadline for this survey has passed.", full: "This survey has reached its response limit.", type: "Type your answer", language: "Language", low: "Not likely", high: "Very likely", failed: "Could not send. Check your internet and try again." },
    hi: { submit: "जवाब भेजें", required: "कृपया इस प्रश्न का उत्तर दें।", empty: "कम से कम एक प्रश्न का उत्तर दें।", thanks: "धन्यवाद। आपका जवाब सेव हो गया है।", closed: "यह सर्वे बंद है।", deadline: "इस सर्वे की अंतिम तारीख निकल चुकी है।", full: "इस सर्वे में जवाबों की सीमा पूरी हो गई है।", type: "अपना उत्तर लिखें", language: "भाषा", low: "बिल्कुल नहीं", high: "ज़रूर", failed: "भेजा नहीं जा सका। इंटरनेट जाँचें और फिर कोशिश करें।" },
    es: { submit: "Enviar respuesta", required: "Responde esta pregunta.", empty: "Responde al menos una pregunta.", thanks: "Gracias. Tu respuesta se ha guardado.", closed: "Esta encuesta está cerrada.", deadline: "El plazo de esta encuesta ha terminado.", full: "Esta encuesta alcanzó su límite de respuestas.", type: "Escribe tu respuesta", language: "Idioma", low: "Nada probable", high: "Muy probable", failed: "No se pudo enviar. Revisa tu conexión." },
    fr: { submit: "Envoyer la réponse", required: "Veuillez répondre à cette question.", empty: "Répondez à au moins une question.", thanks: "Merci. Votre réponse est enregistrée.", closed: "Ce sondage est fermé.", deadline: "La date limite de ce sondage est passée.", full: "Ce sondage a atteint sa limite de réponses.", type: "Saisissez votre réponse", language: "Langue", low: "Peu probable", high: "Très probable", failed: "Envoi impossible. Vérifiez votre connexion." }
  };

  /* ---------------- Small helpers ---------------- */
  let toastTimer;
  function toast(message) {
    const el = $("#toast");
    el.textContent = message;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => (el.hidden = true), 3500);
  }

  async function copy(text, field) {
    try {
      await navigator.clipboard.writeText(text);
      toast("Copied");
    } catch (e) {
      field.select();
      toast("Selected. Press Ctrl+C to copy.");
    }
  }

  function message(title, text, link = true) {
    app.innerHTML = `<section class="sheet center"><h1>${esc(title)}</h1><p>${esc(text)}</p>${link ? `<p><a class="btn" href="#/">Go to your surveys</a></p>` : ""}</section>`;
  }

  // Fill in anything missing so the rest of the code can rely on it.
  function normalise(survey) {
    const s = JSON.parse(JSON.stringify(survey));
    s.theme = s.theme || {};
    s.languages = Array.isArray(s.languages) && s.languages.length ? s.languages : ["en"];
    s.tr = s.tr || {};
    s.questions = Array.isArray(s.questions) ? s.questions : [];
    s.questions.forEach((q) => {
      q.options = Array.isArray(q.options) ? q.options : [];
      q.tr = q.tr || {};
    });
    return s;
  }

  const qText = (q, lang) => (q.tr?.[lang]?.text || "").trim() || q.text;
  const optText = (q, option, lang) => (q.tr?.[lang]?.options?.[option.id] || "").trim() || option.text;

  /* ---------------- Skip logic ---------------- */
  function ruleMatches(rule, answer) {
    if (answer === undefined || answer === "" || (Array.isArray(answer) && !answer.length)) return false;
    const has = Array.isArray(answer) ? answer.includes(rule.value) : String(answer) === String(rule.value);
    if (rule.op === "is") return has;
    if (rule.op === "not") return !has;
    if (rule.op === "lte") return Number(answer) <= Number(rule.value);
    if (rule.op === "gte") return Number(answer) >= Number(rule.value);
    return rule.op === "answered";
  }

  function visibleIds(questions, answers) {
    const visible = new Set();
    for (const q of questions) {
      const rule = q.showIf;
      if (!rule || (visible.has(rule.qid) && ruleMatches(rule, answers[rule.qid]))) visible.add(q.id);
    }
    return visible;
  }

  function ruleOps(source) {
    if (source.type === "single") return [["is", "is"], ["not", "is not"]];
    if (source.type === "multi") return [["is", "includes"], ["not", "does not include"]];
    if (source.type === "text") return [["answered", "is answered"]];
    return [["lte", "is at most"], ["gte", "is at least"], ["is", "is exactly"]];
  }

  function defaultRule(source) {
    const value = hasOptions(source) ? source.options[0]?.id : source.type === "rating" ? "3" : source.type === "nps" ? "6" : "";
    return { qid: source.id, op: ruleOps(source)[0][0], value: value || "" };
  }

  // After moving or deleting things, drop rules that no longer make sense.
  function cleanRules(questions) {
    questions.forEach((q, i) => {
      if (!q.showIf) return;
      const source = questions.slice(0, i).find((s) => s.id === q.showIf.qid);
      if (!source) q.showIf = null;
      else if (!ruleOps(source).some(([op]) => op === q.showIf.op)) q.showIf = defaultRule(source);
      else if (hasOptions(source) && !source.options.some((o) => o.id === q.showIf.value)) q.showIf = defaultRule(source);
    });
  }

  /* ---------------- Theme ---------------- */
  const safeColor = (c) => (/^#[0-9a-f]{6}$/i.test(c || "") ? c : "#2f3fd6");
  const safeLogo = (src) => (/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(src || "") ? src : "");

  function textOn(color) {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(color.slice(i, i + 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? "#111433" : "#ffffff";
  }

  function applyTheme(theme) {
    const color = safeColor(theme?.color);
    document.documentElement.style.setProperty("--accent", color);
    document.documentElement.style.setProperty("--accent-text", textOn(color));
  }

  /* ---------------- Router ---------------- */
  let cleanup = null;
  let renderId = 0;

  async function route() {
    const current = ++renderId;
    if (cleanup) {
      const done = cleanup;
      cleanup = null;
      await done();
    }
    const [path, query] = location.hash.replace(/^#\/?/, "").split("?");
    const [page, id, tab] = path.split("/");
    const params = new URLSearchParams(query || "");

    document.body.className = "";
    document.documentElement.style.removeProperty("--accent");
    document.documentElement.style.removeProperty("--accent-text");

    if (page !== "s" && !Store.user()) return loginView();
    renderTopbar(page);
    app.innerHTML = `<p class="muted">Loading…</p>`;
    window.scrollTo(0, 0);

    try {
      if (page === "s") await respondView(id, { embed: params.has("embed") }, current);
      else if (page === "preview") await respondView(id, { preview: true }, current);
      else if (page === "edit") await editView(id, tab || "questions", current);
      else if (page === "results") await resultsView(id, current);
      else if (page === "billing") await billingView(current);
      else await dashboardView(current);
    } catch (error) {
      console.error(error);
      if (current === renderId) message("Something went wrong", error.message);
    }
  }

  function renderTopbar(page) {
    const user = Store.user();
    $("#topbar").innerHTML = `
      <a class="brand" href="#/"><span class="tick" aria-hidden="true">✓</span>${esc(APP_NAME)}</a>
      <nav>
        <a href="#/" class="${page === "billing" ? "" : "on"}">Surveys</a>
        <a href="#/billing" class="${page === "billing" ? "on" : ""}">Billing</a>
      </nav>
      <div class="who">${Store.mode === "demo"
        ? `<span class="badge">Demo mode</span>`
        : user ? `<span class="email">${esc(user.email)}</span><button class="btn small" id="logout">Log out</button>` : ""}</div>`;
    $("#logout")?.addEventListener("click", async () => {
      await Store.signOut();
      location.hash = "#/";
      route();
    });
  }

  /* ---------------- Login (cloud mode only) ---------------- */
  function loginView() {
    $("#topbar").innerHTML = `<span class="brand"><span class="tick" aria-hidden="true">✓</span>${esc(APP_NAME)}</span>`;
    app.innerHTML = `
      <form class="sheet narrow" id="login">
        <h1>Log in</h1>
        <p class="muted">Create and manage your surveys. People answering them don't need an account.</p>
        <label>Email <input type="email" name="email" required autocomplete="email"></label>
        <label>Password <input type="password" name="password" required minlength="6" autocomplete="current-password"></label>
        <p class="error" id="login-error" hidden></p>
        <div class="actions">
          <button class="btn primary" value="in">Log in</button>
          <button class="btn" value="up">Create account</button>
        </div>
      </form>`;
    $("#login").addEventListener("submit", async (event) => {
      event.preventDefault();
      const form = event.target;
      const action = event.submitter?.value === "up" ? "signUp" : "signIn";
      try {
        await Store[action](form.email.value.trim(), form.password.value);
        route();
      } catch (error) {
        const known = {
          "auth/invalid-credential": "Wrong email or password.",
          "auth/email-already-in-use": "That email already has an account. Use Log in.",
          "auth/weak-password": "Use at least 6 characters for the password.",
          "auth/operation-not-allowed": "Turn on Email/Password sign-in in the Firebase console.",
          "auth/configuration-not-found": "Set up Authentication in the Firebase console first."
        };
        const box = $("#login-error");
        box.textContent = known[error.code] || error.message;
        box.hidden = false;
      }
    });
  }

  /* ---------------- Dashboard ---------------- */
  const option = (text) => ({ id: newId(), text });
  const question = (type, text, extra = {}) => ({ id: newId(), type, text, required: false, options: [], tr: {}, showIf: null, ...extra });

  function blankSurvey(kind) {
    const poll = kind === "poll";
    return {
      title: poll ? "Quick poll" : "Untitled survey",
      description: "",
      questions: [question("single", poll ? "What should we do this weekend?" : "Your first question", { required: true, options: [option("Option 1"), option("Option 2")] })],
      theme: { color: "#2f3fd6", logo: "" },
      languages: ["en"],
      tr: {},
      closed: false,
      closesAt: 0,
      maxResponses: 0
    };
  }

  async function loadSample() {
    const ages = ["Under 18", "18–24", "25–34", "35 or older"].map(option);
    const items = ["Coffee", "Tea", "Sandwich", "Dessert"].map(option);
    const age = question("single", "What is your age group?", { required: true, demographic: true, options: ages });
    const food = question("rating", "How was your food?", { required: true });
    const why = question("text", "What should we improve?", { showIf: { qid: food.id, op: "lte", value: "3" } });
    const nps = question("nps", "How likely are you to recommend us to a friend?", { required: true });
    const order = question("multi", "What did you order?", { options: items });
    age.tr.hi = { text: "आपकी आयु वर्ग क्या है?", options: {} };
    food.tr.hi = { text: "खाना कैसा था?", options: {} };
    why.tr.hi = { text: "हम क्या बेहतर करें?", options: {} };
    nps.tr.hi = { text: "क्या आप हमें किसी दोस्त को सुझाएँगे?", options: {} };
    order.tr.hi = { text: "आपने क्या ऑर्डर किया?", options: {} };

    const survey = { ...blankSurvey(), title: "Sample: Café feedback", description: "Made-up data so you can try the charts.", questions: [age, food, why, nps, order], languages: ["en", "hi"], tr: { hi: { title: "नमूना: कैफ़े फ़ीडबैक" } } };
    const notes = ["Service was slow", "Coffee was cold", "More seating please", "Add vegan options"];
    const responses = range(0, 27).map((i) => {
      const stars = [5, 4, 3, 5, 4, 2, 5][i % 7];
      const answers = {
        [age.id]: ages[(i * 3 + (i % 5)) % 4].id,
        [food.id]: stars,
        [nps.id]: Math.min(10, stars * 2 - (i % 3 === 0 ? 1 : 0)),
        [order.id]: [items[i % 4].id, ...(i % 3 === 0 ? [items[(i + 2) % 4].id] : [])]
      };
      if (stars <= 3) answers[why.id] = notes[i % notes.length];
      return { answers, lang: i % 4 === 0 ? "hi" : "en", seconds: 40 + i, createdAt: Date.now() - ((i * 5) % 13) * 86400000 };
    });
    await Store.addSample(survey, responses.sort((a, b) => a.createdAt - b.createdAt), 37);
  }

  const STATUS = { closed: "Closed", deadline: "Deadline passed", full: "Limit reached" };

  async function dashboardView(current) {
    const surveys = await Store.list();
    if (current !== renderId) return;
    app.innerHTML = `
      <div class="page-head">
        <h1>Your surveys</h1>
        <div class="actions">
          <button class="btn primary" data-new="survey">New survey</button>
          <button class="btn" data-new="poll">New quick poll</button>
          ${Store.mode === "demo" ? `<button class="btn" id="sample">Load sample data</button>` : ""}
        </div>
      </div>
      ${Store.mode === "demo" ? `<p class="note">Demo mode: surveys and answers are saved only in this browser. To collect answers from other people, connect Firebase (see README.md).</p>` : ""}
      ${surveys.length ? `<ul class="survey-list">${surveys.map((s) => {
        const reason = Store.closedReason(s);
        return `<li>
          <div>
            <h2><a href="#/edit/${esc(s.id)}">${esc(s.title || "Untitled survey")}</a></h2>
            <p class="muted"><span class="status ${reason ? "off" : "open"}">${reason ? STATUS[reason] : "Open"}</span> Created ${new Date(s.createdAt).toLocaleDateString()}</p>
            <div class="actions">
              <a class="btn small" href="#/edit/${esc(s.id)}">Edit</a>
              <a class="btn small" href="#/results/${esc(s.id)}">Results</a>
              <a class="btn small" href="#/edit/${esc(s.id)}/share">Share</a>
              <button class="btn small danger" data-delete="${esc(s.id)}">Delete</button>
            </div>
          </div>
          <p class="count"><strong>${Number(s.responseCount) || 0}</strong> ${s.responseCount === 1 ? "response" : "responses"}</p>
        </li>`;
      }).join("")}</ul>` : `<section class="sheet center"><h2>No surveys yet</h2><p>Make your first one with “New survey”.</p></section>`}`;

    $$("[data-new]").forEach((button) => button.addEventListener("click", async () => {
      button.disabled = true;
      const id = await Store.create(blankSurvey(button.dataset.new));
      location.hash = `#/edit/${id}`;
    }));
    $("#sample")?.addEventListener("click", async () => {
      await loadSample();
      route();
    });
    $$("[data-delete]").forEach((button) => button.addEventListener("click", async () => {
      if (!confirm("Delete this survey and all its responses? This cannot be undone.")) return;
      await Store.remove(button.dataset.delete);
      route();
    }));
  }

  /* ---------------- Survey builder ---------------- */
  async function editView(id, tab, current) {
    const found = await Store.get(id);
    if (current !== renderId) return;
    if (!found || found.ownerId !== Store.user().uid) return message("Survey not found", "It may have been deleted.");
    const draft = normalise(found);

    let timer = null;
    let dirty = false;
    async function save() {
      clearTimeout(timer);
      if (!dirty) return;
      dirty = false;
      try {
        await Store.update(draft);
        const label = $("#saved");
        if (label) label.textContent = "All changes saved";
      } catch (error) {
        dirty = true;
        toast("Could not save: " + error.message);
      }
    }
    function touch() {
      dirty = true;
      $("#saved").textContent = "Saving…";
      clearTimeout(timer);
      timer = setTimeout(save, 600);
    }
    const warnUnsaved = (event) => { if (dirty) event.preventDefault(); };
    window.addEventListener("beforeunload", warnUnsaved);
    cleanup = async () => {
      window.removeEventListener("beforeunload", warnUnsaved);
      await save();
    };

    const tabs = [["questions", "Questions"], ["design", "Design"], ["settings", "Settings"], ["share", "Share"]];
    app.innerHTML = `
      <div class="page-head">
        <div><h1>Edit survey</h1><p class="muted" id="saved">All changes saved</p></div>
        <div class="actions">
          <a class="btn" href="#/preview/${esc(id)}">Preview</a>
          <a class="btn" href="#/results/${esc(id)}">Results</a>
        </div>
      </div>
      <nav class="tabs">${tabs.map(([key, label]) => `<a href="#/edit/${esc(id)}/${key}" class="${key === tab ? "on" : ""}">${label}</a>`).join("")}</nav>
      <div id="panel"></div>`;

    const panel = $("#panel");
    if (tab === "design") designTab(panel, draft, touch);
    else if (tab === "settings") settingsTab(panel, draft, touch);
    else if (tab === "share") shareTab(panel, draft);
    else questionsTab(panel, draft, touch);
  }

  function ruleEditor(draft, q, i) {
    if (i === 0) return "";
    const earlier = draft.questions.slice(0, i);
    const source = q.showIf && earlier.find((s) => s.id === q.showIf.qid);
    let detail = "";
    if (source) {
      let values = [];
      if (hasOptions(source)) values = source.options.map((o) => [o.id, o.text]);
      if (source.type === "rating") values = range(1, 5).map((n) => [String(n), String(n)]);
      if (source.type === "nps") values = range(0, 10).map((n) => [String(n), String(n)]);
      detail = `
        <select data-f="ruleOp" aria-label="Condition">${ruleOps(source).map(([op, label]) => `<option value="${op}" ${q.showIf.op === op ? "selected" : ""}>${label}</option>`).join("")}</select>
        ${values.length ? `<select data-f="ruleValue" aria-label="Answer">${values.map(([v, label]) => `<option value="${esc(v)}" data-label-for="${esc(v)}" ${q.showIf.value === v ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>` : ""}`;
    }
    return `<div class="rule">
      <span>Skip logic:</span>
      <select data-f="ruleOn" aria-label="Skip logic">
        <option value="">Always show</option>
        ${earlier.map((s, n) => `<option value="${esc(s.id)}" ${q.showIf?.qid === s.id ? "selected" : ""}>Show only if question ${n + 1}…</option>`).join("")}
      </select>${detail}
    </div>`;
  }

  function questionEditor(draft, q, i) {
    const extra = draft.languages.filter((l) => l !== "en");
    return `<li class="sheet q-edit" data-q="${i}">
      <div class="q-top">
        <strong>Question ${i + 1}</strong>
        <select data-f="type" aria-label="Question type">${Object.entries(TYPES).map(([key, label]) => `<option value="${key}" ${q.type === key ? "selected" : ""}>${label}</option>`).join("")}</select>
        <span class="q-tools">
          <button class="btn small" data-act="up" aria-label="Move up" ${i === 0 ? "disabled" : ""}>↑</button>
          <button class="btn small" data-act="down" aria-label="Move down" ${i === draft.questions.length - 1 ? "disabled" : ""}>↓</button>
          <button class="btn small danger" data-act="del">Delete</button>
        </span>
      </div>
      <input data-f="text" value="${esc(q.text)}" placeholder="Type your question" aria-label="Question text">
      ${hasOptions(q) ? `<div class="options">
        ${q.options.map((o, n) => `<div class="option-row" data-o="${n}">
          <input data-f="option" value="${esc(o.text)}" aria-label="Option ${n + 1}">
          <button class="btn small" data-act="delopt" aria-label="Remove option ${n + 1}" ${q.options.length <= 2 ? "disabled" : ""}>✕</button>
        </div>`).join("")}
        <button class="btn small" data-act="addopt">Add option</button>
      </div>` : ""}
      <div class="checks">
        <label><input type="checkbox" data-f="required" ${q.required ? "checked" : ""}> Required</label>
        ${q.type === "single" ? `<label><input type="checkbox" data-f="demographic" ${q.demographic ? "checked" : ""}> Use for demographic breakdown</label>` : ""}
      </div>
      ${ruleEditor(draft, q, i)}
      ${extra.map((lang) => `<details class="translate"><summary>${LANGS[lang]} translation</summary>
        <input data-f="trText" data-lang="${lang}" value="${esc(q.tr[lang]?.text)}" placeholder="Question in ${LANGS[lang]}" aria-label="Question in ${LANGS[lang]}">
        ${hasOptions(q) ? q.options.map((o) => `<input data-f="trOption" data-lang="${lang}" data-oid="${esc(o.id)}" value="${esc(q.tr[lang]?.options?.[o.id])}" placeholder="${esc(o.text)}" aria-label="Translation of ${esc(o.text)}">`).join("") : ""}
      </details>`).join("")}
    </li>`;
  }

  function questionsTab(panel, draft, touch) {
    const draw = () => {
      panel.innerHTML = `
        <section class="sheet">
          <label>Survey title <input data-f="title" value="${esc(draft.title)}"></label>
          <label>Description <textarea data-f="description" rows="2">${esc(draft.description)}</textarea></label>
        </section>
        ${draft.responseCount ? `<p class="note">This survey already has responses. Changing questions can make old results harder to read.</p>` : ""}
        <ol class="q-list">${draft.questions.map((q, i) => questionEditor(draft, q, i)).join("")}</ol>
        <div class="add-row"><span>Add a question:</span>${Object.entries(TYPES).map(([key, label]) => `<button class="btn" data-act="addq" data-type="${key}">${label.split(" (")[0]}</button>`).join("")}</div>`;
    };
    draw();

    panel.oninput = (event) => {
      const el = event.target;
      const f = el.dataset.f;
      if (!f) return;
      const box = el.closest("[data-q]");
      if (!box) {
        draft[f] = el.value;
        return touch();
      }
      const i = Number(box.dataset.q);
      const q = draft.questions[i];
      let redraw = false;

      if (f === "text") q.text = el.value;
      if (f === "required" || f === "demographic") q[f] = el.checked;
      if (f === "option") {
        const o = q.options[Number(el.closest("[data-o]").dataset.o)];
        o.text = el.value;
        $$(`option[data-label-for="${o.id}"]`, panel).forEach((node) => (node.textContent = el.value));
      }
      if (f === "type") {
        q.type = el.value;
        if (hasOptions(q) && q.options.length < 2) q.options = [option("Option 1"), option("Option 2")];
        if (q.type !== "single") q.demographic = false;
        redraw = true;
      }
      if (f === "ruleOn") {
        const source = draft.questions.find((s) => s.id === el.value);
        q.showIf = source ? defaultRule(source) : null;
        redraw = true;
      }
      if (f === "ruleOp") q.showIf.op = el.value;
      if (f === "ruleValue") q.showIf.value = el.value;
      if (f === "trText" || f === "trOption") {
        const t = (q.tr[el.dataset.lang] = q.tr[el.dataset.lang] || { text: "", options: {} });
        if (f === "trText") t.text = el.value;
        else (t.options = t.options || {})[el.dataset.oid] = el.value;
      }
      touch();
      if (redraw) {
        cleanRules(draft.questions);
        draw();
      }
    };

    panel.onclick = (event) => {
      const button = event.target.closest("[data-act]");
      if (!button) return;
      const act = button.dataset.act;
      const box = button.closest("[data-q]");
      const i = box ? Number(box.dataset.q) : -1;
      const list = draft.questions;

      if (act === "addq") {
        const type = button.dataset.type;
        list.push(question(type, "", { options: type === "single" || type === "multi" ? [option("Option 1"), option("Option 2")] : [] }));
      }
      if (act === "del") {
        if (list.length === 1) return toast("A survey needs at least one question.");
        list.splice(i, 1);
      }
      if (act === "up") [list[i - 1], list[i]] = [list[i], list[i - 1]];
      if (act === "down") [list[i + 1], list[i]] = [list[i], list[i + 1]];
      if (act === "addopt") list[i].options.push(option(`Option ${list[i].options.length + 1}`));
      if (act === "delopt") list[i].options.splice(Number(button.closest("[data-o]").dataset.o), 1);

      cleanRules(list);
      touch();
      draw();
    };
  }

  function shrinkImage(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, 240 / img.width, 120 / img.height);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        URL.revokeObjectURL(url);
        resolve(canvas.toDataURL("image/png"));
      };
      img.onerror = () => reject(new Error("That file is not an image."));
      img.src = url;
    });
  }

  function designTab(panel, draft, touch) {
    const swatches = ["#2f3fd6", "#0f766e", "#b3261e", "#7b2d8e", "#c2410c", "#171b42"];
    const draw = () => {
      const color = safeColor(draft.theme.color);
      const logo = safeLogo(draft.theme.logo);
      applyTheme(draft.theme);
      panel.innerHTML = `
        <section class="sheet">
          <h2>Brand color</h2>
          <div class="swatches">
            ${swatches.map((c) => `<button class="swatch ${c === color ? "on" : ""}" style="background:${c}" data-color="${c}" aria-label="Use color ${c}"></button>`).join("")}
            <label class="inline">Custom <input type="color" id="color" value="${color}"></label>
          </div>
          <h2>Logo</h2>
          <input type="file" id="logo" accept="image/*" aria-label="Upload logo">
          ${logo ? `<p><button class="btn small danger" id="remove-logo">Remove logo</button></p>` : ""}
        </section>
        <section class="sheet survey-head">
          ${logo ? `<img class="logo" src="${logo}" alt="Logo">` : ""}
          <h2>${esc(draft.title)}</h2>
          <p><button class="btn accent" type="button">Send response</button></p>
        </section>`;

      $$("[data-color]", panel).forEach((b) => b.addEventListener("click", () => {
        draft.theme.color = b.dataset.color;
        touch();
        draw();
      }));
      $("#color", panel).addEventListener("change", (e) => {
        draft.theme.color = e.target.value;
        touch();
        draw();
      });
      $("#logo", panel).addEventListener("change", async (e) => {
        if (!e.target.files[0]) return;
        try {
          draft.theme.logo = await shrinkImage(e.target.files[0]);
          touch();
          draw();
        } catch (error) {
          toast(error.message);
        }
      });
      $("#remove-logo", panel)?.addEventListener("click", () => {
        draft.theme.logo = "";
        touch();
        draw();
      });
    };
    draw();
  }

  function localDateTime(ms) {
    if (!ms) return "";
    const d = new Date(ms);
    return new Date(ms - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  }

  function settingsTab(panel, draft, touch) {
    const draw = () => {
      panel.innerHTML = `
        <section class="sheet">
          <h2>When to stop</h2>
          <div class="checks"><label><input type="checkbox" data-f="open" ${draft.closed ? "" : "checked"}> Accepting responses</label></div>
          <label>Close automatically on (leave empty for no deadline)
            <input type="datetime-local" data-f="closesAt" value="${localDateTime(draft.closesAt)}"></label>
          <label>Response limit (quota). 0 means no limit
            <input type="number" min="0" step="1" data-f="maxResponses" value="${Number(draft.maxResponses) || 0}"></label>
        </section>
        <section class="sheet">
          <h2>Languages</h2>
          <p class="muted">English is the main language. Tick more, then type the translations here and under each question.</p>
          <div class="checks">${Object.entries(LANGS).filter(([k]) => k !== "en").map(([k, label]) => `<label><input type="checkbox" data-f="lang" value="${k}" ${draft.languages.includes(k) ? "checked" : ""}> ${label}</label>`).join("")}</div>
          ${draft.languages.filter((l) => l !== "en").map((l) => `
            <label>Title in ${LANGS[l]} <input data-f="trTitle" data-lang="${l}" value="${esc(draft.tr[l]?.title)}"></label>
            <label>Description in ${LANGS[l]} <input data-f="trDescription" data-lang="${l}" value="${esc(draft.tr[l]?.description)}"></label>`).join("")}
        </section>
        <p class="note">Anyone with the link can answer without logging in. No name or email is collected unless you ask for it in a question.</p>`;
    };
    draw();
    panel.oninput = (event) => {
      const el = event.target;
      const f = el.dataset.f;
      if (!f) return;
      if (f === "open") draft.closed = !el.checked;
      if (f === "closesAt") draft.closesAt = el.value ? new Date(el.value).getTime() : 0;
      if (f === "maxResponses") draft.maxResponses = Math.max(0, Math.floor(Number(el.value) || 0));
      if (f === "trTitle" || f === "trDescription") {
        const t = (draft.tr[el.dataset.lang] = draft.tr[el.dataset.lang] || {});
        t[f === "trTitle" ? "title" : "description"] = el.value;
      }
      if (f === "lang") {
        draft.languages = ["en", ...$$('[data-f="lang"]:checked', panel).map((c) => c.value)];
        touch();
        return draw();
      }
      touch();
    };
  }

  function shareTab(panel, draft) {
    const link = shareLink(draft.id);
    const embed = `<iframe src="${link}?embed=1" width="100%" height="700" style="border:0" title="${esc(draft.title)}"></iframe>`;
    panel.innerHTML = `
      ${Store.mode === "demo" ? `<p class="note">Demo mode: this link and embed code work only in this browser. Connect Firebase to share with other people.</p>` : ""}
      <section class="sheet">
        <h2>Survey link</h2>
        <input id="link" readonly value="${esc(link)}" aria-label="Survey link">
        <div class="actions"><button class="btn primary" id="copy-link">Copy link</button><a class="btn" href="${esc(link)}" target="_blank" rel="noopener">Open survey</a></div>
      </section>
      <section class="sheet">
        <h2>Embed on a website</h2>
        <textarea id="embed" readonly rows="3" aria-label="Embed code">${esc(embed)}</textarea>
        <div class="actions"><button class="btn" id="copy-embed">Copy embed code</button></div>
      </section>
      <section class="sheet">
        <h2>Invite by email</h2>
        <label>Email addresses (separate with commas or new lines) <textarea id="emails" rows="3"></textarea></label>
        <label>Subject <input id="subject" value="${esc("Please answer: " + draft.title)}"></label>
        <div class="actions"><button class="btn" id="mail">Open in my email app</button></div>
        <p class="muted">Addresses go in BCC so people don't see each other. You press send in your own email app.</p>
      </section>`;
    $("#copy-link").addEventListener("click", () => copy(link, $("#link")));
    $("#copy-embed").addEventListener("click", () => copy(embed, $("#embed")));
    $("#mail").addEventListener("click", () => {
      const list = $("#emails").value.split(/[\s,;]+/).filter((e) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e));
      if (!list.length) return toast("Add at least one valid email address.");
      const body = `Hello,\n\nPlease take a minute to answer this survey:\n${link}\n\nThank you.`;
      location.href = `mailto:?bcc=${list.map(encodeURIComponent).join(",")}&subject=${encodeURIComponent($("#subject").value)}&body=${encodeURIComponent(body)}`;
    });
  }

  /* ---------------- Respondent form ---------------- */
  async function respondView(id, { preview = false, embed = false }, current) {
    const found = id ? await Store.get(id) : null;
    if (current !== renderId) return;
    document.body.className = `respond${embed ? " embed" : ""}`;
    if (!found) {
      return message("Survey not found", Store.mode === "demo" ? "In demo mode a survey link works only in the browser where the survey was made." : "Check the link and try again.", false);
    }
    const survey = normalise(found);
    applyTheme(survey.theme);

    const browser = (navigator.language || "en").slice(0, 2);
    let lang = survey.languages.includes(browser) ? browser : survey.languages[0];
    const answers = {};
    const started = Date.now();
    const reason = Store.closedReason(survey);

    if (!preview && !reason) {
      let seen = false;
      try {
        seen = Boolean(sessionStorage.getItem("viewed:" + id));
        sessionStorage.setItem("viewed:" + id, "1");
      } catch (e) { /* storage blocked: count the view anyway */ }
      if (!seen) Store.addView(id).catch(() => {});
    }

    function field(q, i, t) {
      const name = `q${i}`;
      const saved = answers[q.id];
      if (hasOptions(q)) {
        const type = q.type === "single" ? "radio" : "checkbox";
        return q.options.map((o) => {
          const checked = Array.isArray(saved) ? saved.includes(o.id) : saved === o.id;
          return `<label class="choice"><input type="${type}" name="${name}" value="${esc(o.id)}" ${checked ? "checked" : ""}><span>${esc(optText(q, o, lang))}</span></label>`;
        }).join("");
      }
      if (q.type === "rating" || q.type === "nps") {
        const numbers = q.type === "rating" ? range(1, 5) : range(0, 10);
        return `<div class="scale ${q.type}">${numbers.map((n) => `<label><input type="radio" name="${name}" value="${n}" ${saved === n ? "checked" : ""}><span>${n}</span></label>`).join("")}</div>
          ${q.type === "nps" ? `<div class="scale-ends"><span>${t.low}</span><span>${t.high}</span></div>` : ""}`;
      }
      return `<textarea name="${name}" rows="3" maxlength="2000" placeholder="${t.type}" aria-label="${esc(qText(q, lang))}">${esc(saved)}</textarea>`;
    }

    function draw() {
      const t = UI[lang] || UI.en;
      const logo = safeLogo(survey.theme.logo);
      const tr = survey.tr[lang] || {};
      app.innerHTML = `
        ${preview ? `<p class="note">Preview: nothing you send here is saved. <a href="#/edit/${esc(id)}">Back to editing</a></p>` : ""}
        <section class="sheet survey-head" lang="${esc(lang)}">
          ${logo ? `<img class="logo" src="${logo}" alt="Logo">` : ""}
          <h1>${esc(tr.title || survey.title)}</h1>
          <p>${esc(tr.description || survey.description)}</p>
          ${survey.languages.length > 1 ? `<label class="inline">${t.language}
            <select id="lang">${survey.languages.map((l) => `<option value="${esc(l)}" ${l === lang ? "selected" : ""}>${esc(LANGS[l] || l)}</option>`).join("")}</select></label>` : ""}
        </section>
        ${reason && !preview ? `<section class="sheet center"><h2>${t[reason]}</h2></section>` : `
        <form id="form" novalidate lang="${esc(lang)}">
          ${survey.questions.map((q, i) => `<fieldset class="sheet" data-i="${i}">
            <legend>${esc(qText(q, lang))}${q.required ? ' <span class="req" aria-label="required">*</span>' : ""}</legend>
            ${field(q, i, t)}
            <p class="error" hidden></p>
          </fieldset>`).join("")}
          <p class="error" id="form-error" hidden></p>
          <button class="btn accent big">${t.submit}</button>
        </form>`}`;

      $("#lang")?.addEventListener("change", (e) => {
        lang = e.target.value;
        draw();
      });
      const form = $("#form");
      if (!form) return;
      form.addEventListener("input", (event) => {
        const box = event.target.closest("fieldset");
        const q = survey.questions[Number(box.dataset.i)];
        const checked = $$("input:checked", box).map((el) => el.value);
        if (q.type === "multi") answers[q.id] = checked;
        else if (q.type === "single") answers[q.id] = checked[0];
        else if (q.type === "text") answers[q.id] = $("textarea", box).value;
        else answers[q.id] = Number(checked[0]);
        $(".error", box).hidden = true;
        applyLogic();
      });
      form.addEventListener("submit", send);
      applyLogic();
    }

    function applyLogic() {
      const visible = visibleIds(survey.questions, answers);
      $$("fieldset[data-i]").forEach((box) => (box.hidden = !visible.has(survey.questions[Number(box.dataset.i)].id)));
    }

    async function send(event) {
      event.preventDefault();
      const t = UI[lang] || UI.en;
      const visible = visibleIds(survey.questions, answers);
      const clean = {};
      let firstMissing = null;
      survey.questions.forEach((q, i) => {
        if (!visible.has(q.id)) return;
        let value = answers[q.id];
        if (typeof value === "string" && q.type === "text") value = value.trim();
        const empty = value === undefined || value === "" || (Array.isArray(value) && !value.length);
        if (!empty) clean[q.id] = value;
        else if (q.required) {
          const box = $(`fieldset[data-i="${i}"]`);
          $(".error", box).textContent = t.required;
          $(".error", box).hidden = false;
          firstMissing = firstMissing || box;
        }
      });
      if (firstMissing) return firstMissing.scrollIntoView({ block: "center" });
      const formError = $("#form-error");
      if (!Object.keys(clean).length) {
        formError.textContent = t.empty;
        formError.hidden = false;
        return;
      }
      if (preview) return toast("Preview only: nothing was saved.");

      const button = $("#form button");
      button.disabled = true;
      try {
        await Store.submit(id, { answers: clean, lang, seconds: Math.round((Date.now() - started) / 1000) });
        app.innerHTML = `<section class="sheet survey-head center"><h1>${t.thanks}</h1></section>`;
        window.scrollTo(0, 0);
      } catch (error) {
        console.error(error);
        button.disabled = false;
        formError.textContent = error.code === "closed" ? t.closed : t.failed;
        formError.hidden = false;
      }
    }

    draw();
  }

  /* ---------------- Results ---------------- */
  function bars(rows, total) {
    return `<div class="bars">${rows.map(([label, count]) => {
      const percent = total ? Math.round((count / total) * 100) : 0;
      return `<div class="bar-row" title="${esc(label)}: ${count} (${percent}%)">
        <span>${esc(label)}</span>
        <span class="track"><span class="fill" style="width:${percent}%"></span></span>
        <span class="num">${count} (${percent}%)</span>
      </div>`;
    }).join("")}</div>`;
  }

  // Valid answers for one question (ignores anything unexpected in the database).
  function valuesFor(q, responses) {
    const valid = (v) => {
      if (q.type === "single") return q.options.some((o) => o.id === v);
      if (q.type === "multi") return Array.isArray(v) && v.length > 0;
      if (q.type === "rating") return Number.isInteger(v) && v >= 1 && v <= 5;
      if (q.type === "nps") return Number.isInteger(v) && v >= 0 && v <= 10;
      return typeof v === "string" && v !== "";
    };
    return responses.map((r) => r.answers?.[q.id]).filter(valid);
  }

  function npsOf(values) {
    const detractors = values.filter((v) => v <= 6).length;
    const promoters = values.filter((v) => v >= 9).length;
    return { detractors, promoters, passives: values.length - detractors - promoters, score: values.length ? Math.round(((promoters - detractors) / values.length) * 100) : null };
  }

  const average = (values) => (values.length ? (values.reduce((a, b) => a + b, 0) / values.length).toFixed(1) : "–");

  function questionResult(q, i, responses) {
    const values = valuesFor(q, responses);
    let body = "";
    if (!values.length) body = `<p class="muted">No answers yet.</p>`;
    else if (hasOptions(q)) {
      body = bars(q.options.map((o) => [o.text, values.filter((v) => (Array.isArray(v) ? v.includes(o.id) : v === o.id)).length]), values.length);
    } else if (q.type === "rating") {
      body = `<p class="big-number">${average(values)} <small>out of 5</small></p>${bars(range(1, 5).reverse().map((n) => [`${n} ★`, values.filter((v) => v === n).length]), values.length)}`;
    } else if (q.type === "nps") {
      const n = npsOf(values);
      const parts = [["Detractors (0–6)", n.detractors, "bad"], ["Passives (7–8)", n.passives, "mid"], ["Promoters (9–10)", n.promoters, "good"]];
      body = `<p class="big-number">${n.score} <small>NPS (from −100 to 100)</small></p>
        <div class="stack">${parts.filter((p) => p[1]).map(([label, count, cls]) => `<span class="${cls}" style="flex:${count}" title="${label}: ${count}"></span>`).join("")}</div>
        <ul class="legend">${parts.map(([label, count, cls]) => `<li><span class="key ${cls}"></span>${label}: ${count}</li>`).join("")}</ul>`;
    } else {
      body = `<ul class="quotes">${values.slice(-50).reverse().map((v) => `<li>${esc(v)}</li>`).join("")}</ul>`;
    }
    return `<section class="sheet"><h3>${i + 1}. ${esc(q.text)}</h3><p class="muted">${values.length} answered</p>${body}</section>`;
  }

  function trend(responses) {
    const days = range(0, 13).reverse().map((back) => {
      const d = new Date();
      d.setHours(0, 0, 0, 0);
      d.setDate(d.getDate() - back);
      return { key: d.toDateString(), label: d.toLocaleDateString(undefined, { day: "numeric", month: "short" }), count: 0 };
    });
    responses.forEach((r) => {
      const day = days.find((d) => d.key === new Date(r.createdAt).toDateString());
      if (day) day.count += 1;
    });
    const max = Math.max(1, ...days.map((d) => d.count));
    return `<section class="sheet"><h3>Responses in the last 14 days</h3>
      <div class="trend">${days.map((d) => `<span class="day" title="${d.label}: ${d.count}"><span class="value">${d.count || ""}</span><span class="column" style="height:${(d.count / max) * 100}px"></span></span>`).join("")}</div>
      <div class="scale-ends"><span>${days[0].label}</span><span>${days[13].label}</span></div>
    </section>`;
  }

  function breakdown(survey, responses) {
    const rating = survey.questions.find((q) => q.type === "rating");
    const nps = survey.questions.find((q) => q.type === "nps");
    return survey.questions.filter((q) => q.type === "single" && q.demographic).map((d) => `
      <section class="sheet"><h3>Breakdown: ${esc(d.text)}</h3>
        <div class="table-scroll"><table>
          <tr><th>Group</th><th>Responses</th>${rating ? "<th>Average rating</th>" : ""}${nps ? "<th>NPS</th>" : ""}</tr>
          ${d.options.map((o) => {
            const group = responses.filter((r) => r.answers?.[d.id] === o.id);
            return `<tr><td>${esc(o.text)}</td><td>${group.length}</td>${rating ? `<td>${average(valuesFor(rating, group))}</td>` : ""}${nps ? `<td>${npsOf(valuesFor(nps, group)).score ?? "–"}</td>` : ""}</tr>`;
          }).join("")}
        </table></div>
      </section>`).join("");
  }

  function answerText(q, value) {
    if (value === undefined || value === null) return "";
    if (hasOptions(q)) return [].concat(value).map((v) => q.options.find((o) => o.id === v)?.text || "").filter(Boolean).join("; ");
    return String(value);
  }

  function table(survey, responses) {
    return [["Submitted at", "Language", ...survey.questions.map((q) => q.text)],
      ...responses.map((r) => [new Date(r.createdAt).toLocaleString(), r.lang || "", ...survey.questions.map((q) => answerText(q, r.answers?.[q.id]))])];
  }

  function downloadCsv(survey, responses) {
    const cell = (value) => {
      let s = String(value);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheets running it as a formula
      return `"${s.replace(/"/g, '""')}"`;
    };
    const csv = "﻿" + table(survey, responses).map((row) => row.map(cell).join(",")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `${survey.title.replace(/[^\p{L}\p{M}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "survey"}-responses.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  async function resultsView(id, current) {
    let filter = "";
    let latest = null;

    function draw() {
      const { survey: raw, responses } = latest;
      if (!raw || raw.ownerId !== Store.user().uid) return message("Survey not found", "It may have been deleted.");
      const survey = normalise(raw);
      const [fq, fo] = filter.split("|");
      const shown = filter ? responses.filter((r) => r.answers?.[fq] === fo) : responses;
      const views = Number(survey.views) || 0;
      const npsQuestion = survey.questions.find((q) => q.type === "nps");
      const demographics = survey.questions.filter((q) => q.type === "single" && q.demographic);
      const rows = table(survey, shown);

      app.innerHTML = `
        <div class="page-head">
          <div><h1>${esc(survey.title)}</h1><p class="muted">Results update by themselves as answers arrive.</p></div>
          <div class="actions no-print">
            <button class="btn primary" id="csv">Export CSV</button>
            <button class="btn" id="pdf">Save as PDF</button>
            <a class="btn" href="#/edit/${esc(id)}">Edit survey</a>
          </div>
        </div>
        <div class="stats">
          <p><strong>${responses.length}</strong> responses</p>
          <p><strong>${views}</strong> times opened</p>
          <p><strong>${views ? Math.min(100, Math.round((responses.length / views) * 100)) + "%" : "–"}</strong> completion rate</p>
          ${npsQuestion ? `<p><strong>${npsOf(valuesFor(npsQuestion, responses)).score ?? "–"}</strong> Net Promoter Score</p>` : ""}
        </div>
        ${demographics.length ? `<label class="inline no-print">Show answers from
          <select id="filter"><option value="">Everyone</option>
            ${demographics.map((d) => `<optgroup label="${esc(d.text)}">${d.options.map((o) => `<option value="${esc(d.id + "|" + o.id)}" ${filter === d.id + "|" + o.id ? "selected" : ""}>${esc(o.text)}</option>`).join("")}</optgroup>`).join("")}
          </select></label>
          ${filter ? `<p class="note">Showing ${shown.length} of ${responses.length} responses.</p>` : ""}` : ""}
        ${trend(shown)}
        ${survey.questions.map((q, i) => questionResult(q, i, shown)).join("")}
        ${breakdown(survey, responses)}
        <details class="sheet" id="all"><summary>All responses (${shown.length})</summary>
          <div class="table-scroll"><table>
            ${rows.map((row, n) => `<tr>${row.map((c) => (n ? `<td>${esc(c)}</td>` : `<th>${esc(c)}</th>`)).join("")}</tr>`).join("")}
          </table></div>
        </details>`;

      $("#csv").addEventListener("click", () => downloadCsv(survey, shown));
      $("#pdf").addEventListener("click", () => {
        $("#all").open = true;
        window.print();
      });
      $("#filter")?.addEventListener("change", (e) => {
        filter = e.target.value;
        draw();
      });
    }

    const owner = await Store.get(id);
    if (current !== renderId) return;
    if (!owner || owner.ownerId !== Store.user().uid) return message("Survey not found", "It may have been deleted.");
    const stop = await Store.watch(id, (data) => {
      if (current !== renderId) return;
      latest = data;
      draw();
    }, (error) => message("Could not load results", error.message));
    if (current !== renderId) return stop();
    cleanup = async () => stop();
  }

  /* ---------------- Billing (demo) ---------------- */
  async function billingView(current) {
    const surveys = await Store.list();
    const monthStart = new Date(new Date().getFullYear(), new Date().getMonth(), 1).getTime();
    let used = 0;
    for (const s of surveys) used += (await Store.responses(s.id)).filter((r) => r.createdAt >= monthStart).length;
    if (current !== renderId) return;

    const free = Number(config.freeResponsesPerMonth ?? 100);
    const extra = Math.max(0, used - free);
    const usageCost = extra * (Number(config.pricePerExtraResponse) || 0);
    let members = "";
    try { members = localStorage.getItem("pollbox:team") || ""; } catch (e) { /* ignore */ }

    app.innerHTML = `
      <div class="page-head"><h1>Billing</h1></div>
      <p class="note no-print">This page is a demo. The numbers are real counts, but nothing is charged automatically. Real subscriptions and usage billing need a server.</p>
      <section class="sheet no-print">
        <h2>This month's usage</h2>
        <p>${used} of ${free} free responses used</p>
        <span class="track"><span class="fill" style="width:${free ? Math.min(100, (used / free) * 100) : used ? 100 : 0}%"></span></span>
        <p class="muted">Pay per use: ${money(config.pricePerExtraResponse)} for each response above ${free}. Estimated extra charge: <strong>${money(usageCost)}</strong></p>
      </section>
      <section class="sheet no-print">
        <h2>Pro plan: ${money(config.proPricePerMonth)} per month</h2>
        <p>Higher response limits and advanced features.</p>
        <button class="btn primary" id="upgrade">Upgrade to Pro</button>
      </section>
      <section class="sheet no-print">
        <h2>Team invoice</h2>
        <label>Team member emails, one per line <textarea id="team" rows="4">${esc(members)}</textarea></label>
      </section>
      <section class="sheet" id="invoice"></section>
      <div class="actions no-print"><button class="btn" id="print">Print or save invoice as PDF</button></div>`;

    function drawInvoice() {
      const list = $("#team").value.split(/\n|,/).map((s) => s.trim()).filter(Boolean);
      const seat = Number(config.pricePerTeamMember) || 0;
      const total = list.length * seat + usageCost;
      $("#invoice").innerHTML = `
        <h2>Sample invoice</h2>
        <p class="muted">${esc(APP_NAME)}, ${new Date().toLocaleDateString(undefined, { month: "long", year: "numeric" })}. Not a tax invoice.</p>
        <div class="table-scroll"><table>
          <tr><th>Item</th><th>Quantity</th><th>Amount</th></tr>
          <tr><td>Team members${list.length ? `<br><small>${list.map(esc).join(", ")}</small>` : ""}</td><td>${list.length}</td><td>${money(list.length * seat)}</td></tr>
          <tr><td>Extra responses (shared workspace)</td><td>${extra}</td><td>${money(usageCost)}</td></tr>
          <tr><th>Total</th><th></th><th>${money(total)}</th></tr>
        </table></div>`;
    }
    drawInvoice();
    $("#team").addEventListener("input", () => {
      try { localStorage.setItem("pollbox:team", $("#team").value); } catch (e) { /* ignore */ }
      drawInvoice();
    });
    $("#print").addEventListener("click", () => window.print());
    $("#upgrade").addEventListener("click", () => {
      const link = String(config.stripePaymentLink || "");
      if (link.startsWith("https://")) window.open(link, "_blank", "noopener");
      else toast("Demo: add your Stripe Payment Link in config.js to take payments.");
    });
  }

  /* ---------------- Start ---------------- */
  (async function start() {
    try {
      await Store.init();
    } catch (error) {
      console.error(error);
      return message("Could not connect to Firebase", "Check your internet connection and the settings in config.js.", false);
    }
    window.addEventListener("hashchange", route);
    route();
  })();
})();
