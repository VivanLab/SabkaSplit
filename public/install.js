// ---------- install app (PWA) ----------
let deferredInstall = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferredInstall = e; });
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent);
function installButtonHtml() {
  if (isStandalone()) return '<div class="install-status installed"><span aria-hidden="true">✓</span><span><b>App installed on this phone</b><small>You can open SabkaSplit from your home screen.</small></span></div>';
  if (deferredInstall) return '<button class="btn install-primary" id="install-app">Install SabkaSplit</button><p class="install-status-note">Tap Install, then confirm on the prompt from your browser.</p>';
  if (isIos()) return '<div class="install-status"><span aria-hidden="true">i</span><span><b>Use Safari on this iPhone</b><small>Follow the iPhone steps below. Apple does not show an automatic install button.</small></span></div>';
  return '<div class="install-status"><span aria-hidden="true">i</span><span><b>Install from your browser menu</b><small>Follow the Android Chrome steps below, or download the Android app.</small></span></div>';
}
async function doInstall() {
  if (deferredInstall) {
    deferredInstall.prompt();
    const choice = await deferredInstall.userChoice.catch(() => null);
    if (choice?.outcome === 'accepted') { deferredInstall = null; toast('Installing… check your home screen'); render(); }
    return;
  }
  toast(isIos() ? 'Tap Share in Safari, then Add to Home Screen' : 'Use the browser menu: Install app / Add to Home Screen');
}

const INSTALL_ICONS = {
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 15V4"/><path d="m7.5 8.5 4.5-4.5 4.5 4.5"/><path d="M5 12v7a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19v-7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8v8M8 12h8"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></svg>',
  shield: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3 5 5.5v5c0 4.6 2.9 8 7 10 4.1-2 7-5.4 7-10v-5Z"/><path d="m9 12 2 2 4-4"/></svg>',
};
function installStep(number, icon, title, text) {
  return `<li class="install-step"><span class="install-step-number">${number}</span><span class="install-step-icon" aria-hidden="true">${icon}</span><span class="install-step-copy"><b>${title}</b><small>${text}</small></span></li>`;
}
function iphoneInstallCardHtml() {
  return `<section class="card install-platform-card" aria-labelledby="install-iphone-title">
    <div class="install-card-head"><span class="install-platform-badge">iPhone</span><span><b id="install-iphone-title">iPhone · Safari</b><small>Add SabkaSplit to your home screen</small></span></div>
    <div class="install-path" aria-label="Share, then Add to Home Screen, then Add"><span>${INSTALL_ICONS.share} Share</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.plus} Add to Home Screen</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.check} Add</span></div>
    <ol class="install-steps">
      ${installStep(1, INSTALL_ICONS.share, 'Tap Share', 'Use the Share button in Safari. It is the square with an arrow pointing up.')}
      ${installStep(2, INSTALL_ICONS.plus, 'Choose “Add to Home Screen”', 'Scroll down in the Share menu if you do not see it at first.')}
      ${installStep(3, INSTALL_ICONS.check, 'Tap Add', 'Keep the name SabkaSplit, then tap Add at the top right.')}
    </ol>
    <p class="install-card-note">The SabkaSplit icon will appear on your home screen and open like an app.</p>
  </section>`;
}
function androidChromeInstallCardHtml() {
  return `<section class="card install-platform-card" aria-labelledby="install-android-title">
    <div class="install-card-head"><span class="install-platform-badge android">Android</span><span><b id="install-android-title">Android · Chrome</b><small>Install directly from Chrome</small></span></div>
    <div class="install-path" aria-label="Chrome menu, then Install app or Add to Home screen, then Install"><span><b class="install-dots" aria-hidden="true">⋮</b> Chrome menu</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.download} Install app</span><i aria-hidden="true">→</i><span>${INSTALL_ICONS.check} Install</span></div>
    <ol class="install-steps">
      ${installStep(1, '<b class="install-dots" aria-hidden="true">⋮</b>', 'Tap the ⋮ menu', 'Use the three-dot menu at the top right of Chrome.')}
      ${installStep(2, INSTALL_ICONS.download, 'Choose “Install app”', 'On some phones this option is called “Add to Home screen”.')}
      ${installStep(3, INSTALL_ICONS.check, 'Tap Install', 'Confirm the prompt. The icon will be added to your home screen.')}
    </ol>
    <p class="install-card-note">No Play Store download is needed for this home-screen app.</p>
  </section>`;
}

// Android APK guide — Account aur sign-in dono par. Drive link server config
// se aata hai; khali ho to saaf "coming soon", kabhi nakli link nahi.
function androidAppHtml(full = false) {
  const url = /^https:\/\/drive\.google\.com\//.test(state.androidDriveUrl || '') ? state.androidDriveUrl : '';
  const steps = `<ol class="install-steps install-warning-steps">
      ${installStep(1, INSTALL_ICONS.download, 'Open the downloaded file', 'Open <b>SabkaSplit.apk</b> from your downloads or Google Drive.')}
      ${installStep(2, INSTALL_ICONS.shield, 'Allow installs from this source', 'If Android asks, turn on <b>Allow from this source</b> or <b>Install unknown apps</b> for Chrome or Drive, then go back.')}
      ${installStep(3, INSTALL_ICONS.shield, 'If Play Protect warns you', 'Tap <b>More details → Install anyway</b>. This warning appears because the app is not on the Play Store yet.')}
      ${installStep(4, INSTALL_ICONS.check, 'Sign in with the same email', 'Use your existing SabkaSplit email. Your lists and balances will be there.')}
    </ol>`;
  if (!full) {
    return `<section class="android-app install-auth-apk" aria-labelledby="install-auth-apk-title">
      <div class="install-card-head"><span class="install-platform-badge apk">APK</span><span><b id="install-auth-apk-title">Android app file</b><small>Optional download from Google Drive</small></span></div>
      <p class="install-apk-intro">Prefer a regular Android app icon? Download the SabkaSplit APK and install it manually.</p>
      ${url
        ? `<a class="btn secondary android-download" href="${esc(url)}" target="_blank" rel="noopener">${INSTALL_ICONS.download} Download Android app (Google Drive)</a>`
        : '<button type="button" class="btn secondary android-download" disabled>Android app download link coming soon</button>'}
      <details class="install-guide install-guide-compact install-warning-guide">
        <summary><span>If an install warning appears</span><span class="install-guide-chevron" aria-hidden="true">▾</span></summary>
        ${steps}
        <div class="install-why"><span aria-hidden="true">${INSTALL_ICONS.shield}</span><p><b>Why does this warning appear?</b><br>Android shows it for apps installed outside the Play Store. Only install the file from the SabkaSplit link above.</p></div>
      </details>
    </section>`;
  }
  return `<section class="card install-platform-card install-apk-card" aria-labelledby="install-apk-title">
    <div class="install-card-head"><span class="install-platform-badge apk">APK</span><span><b id="install-apk-title">Android app file</b><small>Optional download from Google Drive</small></span></div>
    <p class="install-apk-intro">Prefer a regular Android app icon? Download the SabkaSplit APK and install it manually.</p>
    ${url
      ? `<a class="btn install-download-btn" href="${esc(url)}" target="_blank" rel="noopener">${INSTALL_ICONS.download} Download Android app</a><p class="install-download-note">Opens Google Drive · SabkaSplit.apk</p>`
      : '<button type="button" class="btn install-download-btn" disabled>Android app download link coming soon</button>'}
    <h3 class="install-subhead">If Android shows a warning</h3>
    ${steps}
    <div class="install-why"><span aria-hidden="true">${INSTALL_ICONS.shield}</span><p><b>Why does this warning appear?</b><br>Android shows it for apps installed outside the Play Store. Only install the file from the SabkaSplit link above.</p></div>
  </section>`;
}
function installGuideHtml() {
  return `<details class="install-guide install-guide-compact">
    <summary>
      <span class="install-guide-summary-icon" aria-hidden="true">${INSTALL_ICONS.download}</span>
      <span class="install-guide-summary-copy"><b>Make SabkaSplit an app on your phone</b><small>iPhone · Android · APK</small></span>
      <span class="install-guide-chevron" aria-hidden="true">▾</span>
    </summary>
    <div class="install-auth-body">
      <div class="install-benefits install-auth-benefits" aria-label="Install benefits">
        <span>✓ Completely free</span><span>✓ No Play Store needed</span><span>✓ Updates automatically</span>
      </div>
      ${(isStandalone() || deferredInstall) ? installButtonHtml() : ''}
      <div class="install-section-head install-auth-section-head"><b>Choose your phone</b><small>Follow only the card for your phone.</small></div>
      ${iphoneInstallCardHtml()}
      ${androidChromeInstallCardHtml()}
      ${androidAppHtml()}
      <p class="install-footnote">Your account stays the same everywhere. Sign in with the same email on the home-screen app, Android app and website.</p>
    </div>
  </details>`;
}
function installPageHtml() {
  return `<section class="card install-hero" aria-labelledby="install-page-title">
      <img src="/icon-192.png" alt="" class="install-hero-icon">
      <div class="install-hero-copy">
        <span class="install-eyebrow">Free · No ads</span>
        <h2 id="install-page-title">Install SabkaSplit</h2>
        <p>Put SabkaSplit on your home screen for faster access to your splits, cashbook and balances.</p>
      </div>
      <div class="install-benefits" aria-label="Install benefits">
        <span>✓ Completely free</span><span>✓ No Play Store needed</span><span>✓ Updates automatically</span>
      </div>
      ${installButtonHtml()}
    </section>
    <div class="install-section-head"><b>Choose your phone</b><small>Follow only the card for your phone.</small></div>
    ${iphoneInstallCardHtml()}
    ${androidChromeInstallCardHtml()}
    ${androidAppHtml(true)}
    <p class="install-footnote">Your account stays the same everywhere. Sign in with the same email on the home-screen app, Android app and website.</p>`;
}

