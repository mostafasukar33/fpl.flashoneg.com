// بيختار الوضع (نهاري/ليلي) قبل ما الصفحة ترسم عشان الشاشة متومضش.
// القيمة في localStorage 'theme': 'light' أو 'dark' أو 'auto' (زي إعداد الموبايل).
(function () {
  try {
    var t = localStorage.getItem('theme') || 'auto';
    var light = t === 'light' || (t === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
    var d = document.documentElement;
    d.setAttribute('data-theme', light ? 'light' : 'dark');
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute('content', light ? '#f2f4f7' : '#0a0e13');
    var s = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
    if (s) s.setAttribute('content', light ? 'default' : 'black-translucent');
  } catch (e) {}
})();
