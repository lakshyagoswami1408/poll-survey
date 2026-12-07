# Online Poll & Survey System

Create polls and surveys, share them with a link, and see live results.
Built with HTML, CSS and JavaScript. No installation or build step.

## Files

| File | What it does |
|---|---|
| `index.html` | The page |
| `style.css` | The design |
| `app.js` | Survey builder, form, results, billing |
| `store.js` | Saves data (browser or Firebase) |
| `config.js` | Your settings (the only file you need to edit) |
| `firestore.rules` | Database security rules |

## Run it on your computer

Keep all files in one folder and double-click `index.html`.
It starts in **demo mode**: data stays in your browser. Click **Load sample data** to see the charts.

## Put it online with GitHub Pages

1. Create a free account on github.com.
2. Click **+** (top right) > **New repository**. Name it `poll-survey`, choose **Public**, click **Create repository**.
3. On the next page click **uploading an existing file**, drag in all the files, click **Commit changes**.
4. Open **Settings** > **Pages**. Under **Build and deployment**, set Source to **Deploy from a branch**, Branch to **main** and **/ (root)**, then **Save**.
5. Wait a few minutes and refresh. Your site is at `https://YOUR-USERNAME.github.io/poll-survey/`.

## Connect the database (needed to collect answers from others)

GitHub Pages only serves files, so Firebase provides the backend, database and logins.

1. Go to console.firebase.google.com and create a project (Google Analytics is not needed).
2. On the project page click the web icon `</>`, give the app a name and register it. Copy the `firebaseConfig` values.
3. **Security > Authentication** > Get started > enable **Email/Password**.
4. **Databases & Storage > Firestore** > **Create database** > production mode.
5. Open the **Rules** tab, replace everything with the contents of `firestore.rules`, click **Publish**.
6. On GitHub open `config.js`, click the pencil icon, replace `firebase: null,` with your values:

```js
firebase: {
  apiKey: "...",
  authDomain: "...",
  projectId: "...",
  appId: "..."
},
```

7. Click **Commit changes**, wait a few minutes, refresh your site and click **Create account**.

The Firebase `apiKey` is designed to be visible in website code. The security rules protect your data.

## Features

| Requirement | How it works |
|---|---|
| Question types | Multiple choice, checkboxes, rating, NPS, open text |
| Skip logic | Show a question only for certain earlier answers |
| Anonymous responses | No login needed to answer |
| Custom themes | Brand color and logo per survey |
| Deadline and quota | Closes on a date or at a response limit |
| Sharing | Link and embed code |
| Email invites | Opens your email app with addresses in BCC |
| Multilingual | English plus Hindi, Spanish, French (you type the translations) |
| Analytics | Live charts, completion rate, 14-day trend, demographic breakdown |
| Export | CSV, and PDF through the print window |
| Mobile friendly | Layout adapts to phones |

## What is only a demo

- **Payments:** "Upgrade to Pro" opens a Stripe Payment Link if you add one in `config.js`. It does not unlock anything automatically. Stripe accounts are invite-only in India.
- **Usage billing and team invoices:** calculated and printable, but nothing is charged or sent.

Real billing needs a server that can confirm payments.
