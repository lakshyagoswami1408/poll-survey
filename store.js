// Data layer. It has two versions with the same functions:
//   demo  -> saves in this browser (localStorage)
//   cloud -> saves in Firebase (login + Firestore database)
(function () {
  "use strict";

  const config = window.APP_CONFIG || {};
  const useCloud = Boolean(config.firebase && config.firebase.apiKey);
  const FIREBASE_VERSION = "13.4.0";

  // Only these fields change when a creator edits a survey.
  const EDITABLE = ["title", "description", "questions", "theme", "languages", "tr", "closed", "closesAt", "maxResponses"];

  const clone = (value) => JSON.parse(JSON.stringify(value));
  const pick = (obj, keys) => clone(Object.fromEntries(keys.filter((k) => obj[k] !== undefined).map((k) => [k, obj[k]])));

  // Why is a survey not accepting answers? Returns null when it is open.
  function closedReason(survey) {
    if (survey.closed) return "closed";
    if (survey.closesAt && Date.now() >= survey.closesAt) return "deadline";
    if (survey.maxResponses && survey.responseCount >= survey.maxResponses) return "full";
    return null;
  }

  function closedError() {
    const error = new Error("This survey is not accepting responses.");
    error.code = "closed";
    return error;
  }

  /* ---------------- Demo mode ---------------- */
  function demoStore() {
    const KEY = "pollbox:data";
    const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(10)), (n) => n.toString(36).padStart(2, "0")).join("");

    function read() {
      try {
        return JSON.parse(localStorage.getItem(KEY)) || { surveys: {}, responses: {} };
      } catch (e) {
        return { surveys: {}, responses: {} };
      }
    }
    function write(data) {
      localStorage.setItem(KEY, JSON.stringify(data));
      window.dispatchEvent(new Event("pollbox:change"));
    }
    function newSurvey(fields) {
      return { ...clone(fields), id: randomId(), ownerId: "demo", responseCount: 0, views: 0, createdAt: Date.now() };
    }

    return {
      mode: "demo",
      async init() {},
      user: () => ({ uid: "demo", email: "" }),
      async list() {
        return Object.values(read().surveys).sort((a, b) => b.createdAt - a.createdAt);
      },
      async get(id) {
        const surveys = read().surveys;
        return Object.prototype.hasOwnProperty.call(surveys, id) ? surveys[id] : null;
      },
      async create(fields) {
        const data = read();
        const survey = newSurvey(fields);
        data.surveys[survey.id] = survey;
        data.responses[survey.id] = [];
        write(data);
        return survey.id;
      },
      async update(survey) {
        const data = read();
        if (!data.surveys[survey.id]) return;
        Object.assign(data.surveys[survey.id], pick(survey, EDITABLE));
        write(data);
      },
      async remove(id) {
        const data = read();
        delete data.surveys[id];
        delete data.responses[id];
        write(data);
      },
      async addView(id) {
        const data = read();
        if (!data.surveys[id]) return;
        data.surveys[id].views += 1;
        write(data);
      },
      async submit(id, response) {
        const data = read();
        const survey = data.surveys[id];
        if (!survey || closedReason(survey)) throw closedError();
        data.responses[id].push({ ...clone(response), id: randomId(), createdAt: Date.now() });
        survey.responseCount += 1;
        write(data);
      },
      async responses(id) {
        return read().responses[id] || [];
      },
      // Calls onData now and again every time the data changes (also from other tabs).
      async watch(id, onData) {
        const emit = () => {
          const data = read();
          onData({ survey: data.surveys[id] || null, responses: data.responses[id] || [] });
        };
        window.addEventListener("storage", emit);
        window.addEventListener("pollbox:change", emit);
        emit();
        return () => {
          window.removeEventListener("storage", emit);
          window.removeEventListener("pollbox:change", emit);
        };
      },
      // Used by the "Load sample data" button.
      async addSample(fields, responses, views) {
        const data = read();
        const survey = newSurvey(fields);
        survey.responseCount = responses.length;
        survey.views = views;
        data.surveys[survey.id] = survey;
        data.responses[survey.id] = responses.map((r) => ({ ...r, id: randomId() }));
        write(data);
        return survey.id;
      }
    };
  }

  /* ---------------- Cloud mode (Firebase) ---------------- */
  function cloudStore() {
    let F, A, db, auth;
    let currentUser = null;

    const surveyRef = (id) => F.doc(db, "surveys", id);
    const responsesRef = (id) => F.collection(db, "surveys", id, "responses");
    const toSurvey = (snap) => ({ ...snap.data(), id: snap.id });
    const toList = (snap) => snap.docs.map((d) => ({ ...d.data(), id: d.id }));
    const byTime = (a, b) => a.createdAt - b.createdAt;

    return {
      mode: "cloud",
      async init() {
        const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}/`;
        const [appModule, authModule, storeModule] = await Promise.all([
          import(base + "firebase-app.js"),
          import(base + "firebase-auth.js"),
          import(base + "firebase-firestore.js")
        ]);
        const app = appModule.initializeApp(config.firebase);
        A = authModule;
        F = storeModule;
        auth = A.getAuth(app);
        db = F.getFirestore(app);
        await new Promise((resolve) => {
          A.onAuthStateChanged(auth, (user) => {
            currentUser = user;
            resolve();
          });
        });
      },
      user: () => (currentUser ? { uid: currentUser.uid, email: currentUser.email } : null),
      async signUp(email, password) {
        currentUser = (await A.createUserWithEmailAndPassword(auth, email, password)).user;
      },
      async signIn(email, password) {
        currentUser = (await A.signInWithEmailAndPassword(auth, email, password)).user;
      },
      async signOut() {
        await A.signOut(auth);
        currentUser = null;
      },
      async list() {
        const q = F.query(F.collection(db, "surveys"), F.where("ownerId", "==", currentUser.uid));
        return toList(await F.getDocs(q)).sort((a, b) => b.createdAt - a.createdAt);
      },
      async get(id) {
        const snap = await F.getDoc(surveyRef(id));
        return snap.exists() ? toSurvey(snap) : null;
      },
      async create(fields) {
        const ref = F.doc(F.collection(db, "surveys"));
        await F.setDoc(ref, { ...clone(fields), ownerId: currentUser.uid, responseCount: 0, views: 0, createdAt: Date.now() });
        return ref.id;
      },
      async update(survey) {
        await F.updateDoc(surveyRef(survey.id), pick(survey, EDITABLE));
      },
      async remove(id) {
        const snap = await F.getDocs(responsesRef(id));
        for (const d of snap.docs) await F.deleteDoc(d.ref);
        await F.deleteDoc(surveyRef(id));
      },
      async addView(id) {
        await F.updateDoc(surveyRef(id), { views: F.increment(1) });
      },
      // The response and the counter are saved together, so the database
      // rules (firestore.rules) can enforce the deadline and quota.
      async submit(id, response) {
        const ref = F.doc(responsesRef(id));
        const batch = F.writeBatch(db);
        batch.set(ref, { ...clone(response), createdAt: Date.now() });
        batch.update(surveyRef(id), { responseCount: F.increment(1), lastResponseId: ref.id });
        try {
          await batch.commit();
        } catch (error) {
          const survey = await this.get(id);
          if (!survey || closedReason(survey)) throw closedError();
          throw error;
        }
      },
      async responses(id) {
        return toList(await F.getDocs(responsesRef(id))).sort(byTime);
      },
      async watch(id, onData, onError) {
        let survey;
        let responses;
        const emit = () => {
          if (survey !== undefined && responses !== undefined) onData({ survey, responses });
        };
        const stopSurvey = F.onSnapshot(surveyRef(id), (snap) => {
          survey = snap.exists() ? toSurvey(snap) : null;
          emit();
        }, onError);
        const stopResponses = F.onSnapshot(responsesRef(id), (snap) => {
          responses = toList(snap).sort(byTime);
          emit();
        }, onError);
        return () => {
          stopSurvey();
          stopResponses();
        };
      }
    };
  }

  window.Store = useCloud ? cloudStore() : demoStore();
  window.Store.closedReason = closedReason;
})();
