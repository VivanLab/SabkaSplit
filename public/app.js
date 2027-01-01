'use strict';
// Cache-safe loader: purana cached index sirf app.js load karta hai, isliye
// app.js khud saare hisse sahi order me load karta hai (split files chhoti
// rehti hain, deploy upload fast, purana page bhi tootta nahi).
(function () {
  var files = ['install.js','app-core.js','app-chat.js','app-auth.js','app-shell.js',
    'app-activity.js','app-views.js','app-detail.js','app-settlements.js','app-receipt.js','date-wheel.js','cashbook.js','cashbook-2.js','pdf-import.js','csv-import.js','push-settings.js','app-boot.js'];
  var v = '?v=ss-v1.12.81';
  files.forEach(function (f) {
    var s = document.createElement('script');
    s.src = '/' + f + v;
    s.async = false;
    document.head.appendChild(s);
  });
})();
