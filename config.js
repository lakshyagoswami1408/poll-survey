// Settings for your website. This is the only file you need to edit.
window.APP_CONFIG = {
  appName: "PollBox",

  // null = demo mode: everything is saved only in your own browser.
  // To collect answers from other people, replace null with your Firebase
  // config (see "Connect the database" in README.md). It looks like this:
  //
  // firebase: {
  //   apiKey: "AIza...",
  //   authDomain: "your-project.firebaseapp.com",
  //   projectId: "your-project",
  //   appId: "1:1234567890:web:abc123"
  // },
  firebase: null,

  // Billing page (demo). Paste a Stripe Payment Link here to make the
  // "Upgrade to Pro" button open it. Leave empty to keep it as a demo.
  stripePaymentLink: "",
  currency: "₹",
  proPricePerMonth: 499,
  freeResponsesPerMonth: 100,
  pricePerExtraResponse: 1,
  pricePerTeamMember: 199
};
