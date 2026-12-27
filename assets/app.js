/* 정프로의 별별 이야기 — 메뉴 접힘 · 클라이언트 검색 · 공유·PDF · 좋아요·댓글·관리자 숨김 */

/* 좋아요·댓글·관리자 숨김 백엔드 URL (Google Apps Script 웹 앱 배포 주소, .../exec).
   비워 두면 서버 연동 기능(좋아요·댓글·관리자 숨김)은 숨기고 공유·PDF 버튼만 표시합니다.
   Apps Script 배포 후 이 값을 채우면 좋아요·댓글·관리자 숨김 기능이 자동으로 활성화됩니다. */
const ENGAGEMENT_API_URL = "https://script.google.com/macros/s/AKfycbww_CzivxxgOrY6yqjWbY-D-5mqHh34-4R9d0ZR3cBuZKo-PkFu2tphKjcTeRnfmDdS/exec";

(function () {
  "use strict";

  var root = document.documentElement;
  var base = root.getAttribute("data-base") || "";
  var apiUrl = String(ENGAGEMENT_API_URL || "").trim().replace(/\/+$/, "");
  var apiEnabled = !!apiUrl;

  /* ------------------------------------------------ 관리자 비공개 숨김 목록 */
  var hiddenSlugsPromise = null;
  function fetchHiddenSlugs() {
    if (!apiEnabled) return Promise.resolve([]);
    if (!hiddenSlugsPromise) {
      var sep = apiUrl.indexOf("?") === -1 ? "?" : "&";
      hiddenSlugsPromise = fetch(apiUrl + sep + "action=listVisibility", { method: "GET", cache: "no-store" })
        .then(function (res) {
          if (!res.ok) throw new Error("HTTP " + res.status);
          return res.json();
        })
        .then(function (res) {
          if (res && res.ok && res.views) applyPopularPosts(res.views);
          if (!res || !res.ok || !Array.isArray(res.hiddenSlugs)) return [];
          return res.hiddenSlugs.map(String);
        })
        .catch(function () { return []; });
    }
    return hiddenSlugsPromise;
  }
  function resetHiddenSlugs() { hiddenSlugsPromise = null; }
  function hiddenSlugSet(list) {
    var set = {};
    (list || []).forEach(function (s) { set[String(s)] = true; });
    return set;
  }

  /* ------------------------------------------------ 관리자 기기 표시
     주소 끝에 #admin 을 붙여 한 번 열면 이 기기에서 '관리자 설정' 버튼이 보입니다. (#admin-off 로 해제)
     버튼을 가리는 편의 기능일 뿐이고, 실제 보호는 서버의 관리자 비밀번호 확인이 맡습니다. */
  var ADMIN_KEY = "jungpro_admin_device";
  /* 관리자 전용 '수정'·'삭제'가 여는 비공개 원본 저장소(GitHub)의 글 파일 주소.
     저장소가 비공개라서 권한 있는 GitHub 계정으로 로그인해야 열립니다. */
  var SOURCE_REPO_URL = "https://github.com/jungpro-insu/site-source/";
  var adminDevice = false;
  try {
    if (window.location.hash === "#admin") window.localStorage.setItem(ADMIN_KEY, "1");
    if (window.location.hash === "#admin-off") window.localStorage.removeItem(ADMIN_KEY);
    adminDevice = window.localStorage.getItem(ADMIN_KEY) === "1";
  } catch (e) { adminDevice = window.location.hash === "#admin"; }
  window.addEventListener("hashchange", function () {
    if (/^#admin(-off)?$/.test(window.location.hash)) window.location.reload();
  });

  /* ------------------------------------------------ 왼쪽 메뉴: 많이 읽은 글
     조회수가 비슷하면(5회 또는 10% 이내) 최신 글을 앞에 둡니다. 조회 기록이 없으면 '최근 글' 그대로 둡니다. */
  function rankPopular(items) {
    var byViews = items.slice().sort(function (a, b) { return b.views - a.views || a.order - b.order; });
    var ranked = [];
    while (byViews.length) {
      var top = byViews[0].views;
      var gap = Math.max(5, top * 0.1);
      var group = byViews.filter(function (x) { return top - x.views <= gap; });
      byViews = byViews.slice(group.length);
      ranked = ranked.concat(group.sort(function (a, b) { return a.order - b.order; }));
    }
    return ranked;
  }
  function applyPopularPosts(views) {
    var box = document.querySelector("[data-sidebar-posts]");
    if (!box) return;
    var items = Array.prototype.map.call(box.querySelectorAll(".recent-item"), function (el, i) {
      return { el: el, order: i, views: Number(views[el.getAttribute("data-post-slug")]) || 0 };
    });
    if (!items.some(function (x) { return x.views > 0; })) return;
    rankPopular(items).forEach(function (x) { box.appendChild(x.el); });
    var heading = box.querySelector("[data-sidebar-heading]");
    if (heading) heading.textContent = "많이 읽은 글";
    limitSidebarPosts({});
  }
  function limitSidebarPosts(hiddenSet) {
    var box = document.querySelector("[data-sidebar-posts]");
    if (!box) return;
    var limit = Number(box.getAttribute("data-limit")) || 5;
    var shown = 0;
    Array.prototype.forEach.call(box.querySelectorAll(".recent-item"), function (el) {
      var off = !!hiddenSet[el.getAttribute("data-post-slug")] || shown >= limit;
      el.hidden = off;
      if (!off) shown += 1;
    });
  }

  /* 글 조회 기록: 같은 기기에서 같은 글은 하루 한 번만 셉니다. 관리자 기기와 미리보기 주소는 세지 않습니다. */
  function countView(slug) {
    if (!apiEnabled || !slug || adminDevice) return;
    if (window.location.hostname !== "jungpro-insu.github.io") return;
    trackReferral(slug);
    var key = "jungpro_viewed_" + slug;
    var today = new Date().toISOString().slice(0, 10);
    try {
      if (window.localStorage.getItem(key) === today) return;
      window.localStorage.setItem(key, today);
    } catch (e) { return; }
    fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({ action: "view", slug: slug }),
      keepalive: true
    }).catch(function () { /* 조회 기록은 실패해도 화면에 영향이 없습니다. */ });
  }

  /* 유입 경로 기록: 같은 기기에서 같은 글·같은 source 는 하루 한 번만 셉니다. */
  function trackReferral(slug) {
    if (!apiEnabled || !slug || adminDevice) return;
    if (window.location.hostname !== "jungpro-insu.github.io") return;
    var qs;
    try { qs = new URLSearchParams(window.location.search); } catch (e) { qs = null; }
    var utmSource = qs ? String(qs.get("utm_source") || "").trim().toLowerCase() : "";
    var utmMedium = qs ? String(qs.get("utm_medium") || "").trim().toLowerCase() : "";
    var utmCampaign = qs ? String(qs.get("utm_campaign") || "").trim() : "";
    var rawRef = document.referrer || "";
    var source = utmSource || hostSource(rawRef);
    var key = "jungpro_ref_" + slug + "_" + source;
    var today = new Date().toISOString().slice(0, 10);
    try {
      if (window.localStorage.getItem(key) === today) return;
      window.localStorage.setItem(key, today);
    } catch (e) { return; }
    fetch(apiUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify({
        action: "trackVisit",
        slug: slug,
        source: source,
        medium: utmMedium,
        campaign: utmCampaign,
        referrer: rawRef.slice(0, 300),
        path: window.location.pathname
      }),
      keepalive: true
    }).catch(function () { /* 유입 기록은 실패해도 화면에 영향이 없습니다. */ });
  }

  function hostSource(ref) {
    if (!ref) return "direct";
    try {
      var h = new URL(ref).hostname.replace(/^www\./, "").toLowerCase();
      if (/(^|\.)threads\.(net|com)$/.test(h)) return "threads";
      if (/(^|\.)instagram\.com$/.test(h)) return "instagram";
      if (/(^|\.)(facebook\.com|fb\.com|fb\.me)$/.test(h)) return "facebook";
      if (/(^|\.)(kakao\.com|kakaotalk\.com|kakao\.co\.kr)$/.test(h)) return "kakao";
      if (/(^|\.)blog\.naver\.com$/.test(h) || h === "naver.me") return "naver_blog";
      if (/(^|\.)naver\.com$/.test(h)) return "naver";
      if (/(^|\.)google\.[a-z.]+$/.test(h)) return "google";
      if (/(^|\.)daum\.net$/.test(h)) return "daum";
      return h.slice(0, 60);
    } catch (e) { return "other"; }
  }

  /* ------------------------------------------------ 글 제목 고정 (모바일 전용 전환)
     PC(≥961px) 게시글 페이지에서는 CSS 가 상단 제목 바를 항상 고정하므로 이 토글을 쓰지 않는다.
     모바일(≤960px)에서만 글 제목이 화면 위로 지나가면 topbar 에 글 제목을 보여 주고,
     맨 위로 돌아오면 사이트 이름으로 되돌린다. */
  (function () {
    var title = document.querySelector(".post-title");
    var bar = document.querySelector(".topbar-post");
    if (!title || !bar) return;
    var mq = window.matchMedia ? window.matchMedia("(max-width: 960px)") : null;
    var ticking = false;
    function update() {
      ticking = false;
      if (mq && !mq.matches) {
        document.body.classList.remove("is-reading");
        return;
      }
      var rect = title.getBoundingClientRect();
      document.body.classList.toggle("is-reading", rect.bottom <= 80);
    }
    function onScroll() {
      if (ticking) return;
      ticking = true;
      if (window.requestAnimationFrame) window.requestAnimationFrame(update);
      else update();
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", update);
    if (mq) {
      if (mq.addEventListener) mq.addEventListener("change", update);
      else if (mq.addListener) mq.addListener(update);
    }
    update();
  })();

  /* 아카이브·카테고리 카드, 사이드바 글 목록, 목록 개수에서 숨김 글을 가립니다. */
  function applyHiddenToPage(hiddenSlugs) {
    if (!hiddenSlugs || !hiddenSlugs.length) return;
    var set = hiddenSlugSet(hiddenSlugs);
    Array.prototype.forEach.call(
      document.querySelectorAll(".post-card[data-post-slug]"),
      function (el) {
        var slug = el.getAttribute("data-post-slug");
        if (slug && set[slug]) el.hidden = true;
      }
    );

    limitSidebarPosts(set);

    var sectionCount = document.querySelector(".section-count");
    if (sectionCount) {
      var visible = document.querySelectorAll(".post-card[data-post-slug]:not([hidden])").length;
      sectionCount.textContent = "전체 " + visible + "편 · 최신순";
    }
    var pageCount = document.querySelector(".page-count");
    if (pageCount && document.querySelector(".post-list .post-card[data-post-slug]") !== null) {
      var visibleCat = document.querySelectorAll(".post-card[data-post-slug]:not([hidden])").length;
      pageCount.textContent = "글 " + visibleCat + "편";
    }

    /* 사이드바의 아카이브·카테고리 개수도 숨김 글을 빼고 다시 계산합니다. */
    loadIndex().then(function (items) {
      if (!Array.isArray(items) || !items.length) return;
      var total = 0;
      var byCat = {};
      items.forEach(function (it) {
        if (set[String(it.id)]) return;
        total += 1;
        byCat[it.category] = (byCat[it.category] || 0) + 1;
      });
      Array.prototype.forEach.call(document.querySelectorAll("[data-nav-count]"), function (el) {
        var key = el.getAttribute("data-nav-count");
        var badge = el.querySelector(".nav-count");
        /* 큰 메뉴는 "silson,health" 처럼 여러 카테고리를 쉼표로 묶어 합산합니다. */
        var sum = String(key).split(",").reduce(function (n, k) { return n + (byCat[k] || 0); }, 0);
        if (badge) badge.textContent = String(key === "all" ? total : sum);
      });
    });
  }

  /* ------------------------------------------------ 모바일 사이드바 */
  var toggle = document.getElementById("menu-toggle");
  var closeBtn = document.getElementById("sidebar-close");
  var overlay = document.getElementById("sidebar-overlay");

  function setOpen(open) {
    document.body.classList.toggle("sidebar-open", open);
    if (toggle) toggle.setAttribute("aria-expanded", open ? "true" : "false");
  }
  if (toggle) {
    toggle.addEventListener("click", function () {
      setOpen(!document.body.classList.contains("sidebar-open"));
    });
  }
  if (overlay) overlay.addEventListener("click", function () { setOpen(false); });
  if (closeBtn) closeBtn.addEventListener("click", function () { setOpen(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") {
      setOpen(false);
      hideQuick();
    }
  });

  /* ------------------------------------------------ 검색 공통 */
  var indexPromise = null;
  function loadIndex() {
    if (!indexPromise) {
      indexPromise = fetch(base + "search-index.json")
        .then(function (r) { return r.json(); })
        .catch(function () { return []; });
    }
    return indexPromise;
  }

  function norm(s) {
    return String(s || "").toLowerCase().replace(/\s+/g, "");
  }
  function tokensOf(q) {
    return String(q || "").trim().toLowerCase().split(/\s+/).filter(Boolean);
  }
  function matches(item, toks) {
    if (!toks.length) return false;
    var hay = norm(item.title + " " + item.excerpt + " " + item.text + " " + item.categoryName);
    return toks.every(function (t) { return hay.indexOf(norm(t)) !== -1; });
  }
  function score(item, toks) {
    var t = norm(item.title), e = norm(item.excerpt), b = norm(item.text);
    var s = 0;
    toks.forEach(function (tok) {
      var n = norm(tok);
      if (!n) return;
      s += (t.split(n).length - 1) * 8;
      s += (e.split(n).length - 1) * 3;
      s += Math.min(b.split(n).length - 1, 20);
    });
    return s;
  }
  function sortResults(items, toks) {
    return items.slice().sort(function (a, b) {
      var diff = score(b, toks) - score(a, toks);
      if (diff !== 0) return diff;
      if (a.date < b.date) return 1;
      if (a.date > b.date) return -1;
      return 0;
    });
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  function highlight(text, toks) {
    var out = escapeHtml(text);
    var parts = [];
    var seen = {};
    toks.forEach(function (t) {
      var e = escapeHtml(t).trim();
      if (!e || seen[e]) return;
      seen[e] = true;
      parts.push(escapeRegExp(e));
    });
    if (!parts.length) return out;
    parts.sort(function (a, b) { return b.length - a.length; });
    var re = new RegExp("(" + parts.join("|") + ")", "gi");
    return out.replace(re, "<mark>$1</mark>");
  }
  function formatDate(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return iso || "";
    return Number(m[1]) + "년 " + Number(m[2]) + "월 " + Number(m[3]) + "일";
  }

  /* ------------------------------------------------ 사이드바 빠른 검색 */
  var searchInput = document.getElementById("search-input");
  var quickBox = document.getElementById("quick-results");
  var quickTimer = null;

  function hideQuick() {
    if (quickBox) {
      quickBox.hidden = true;
      quickBox.innerHTML = "";
    }
  }
  function renderQuick(q) {
    if (!quickBox) return;
    var query = String(q || "").trim();
    if (!query) { hideQuick(); return; }
    Promise.all([loadIndex(), fetchHiddenSlugs()]).then(function (pair) {
      var items = pair[0] || [];
      var hiddenSet = hiddenSlugSet(pair[1]);
      var toks = tokensOf(query);
      var res = sortResults(items.filter(function (it) {
        return !hiddenSet[String(it.id)] && matches(it, toks);
      }), toks);
      if (!res.length) {
        quickBox.innerHTML = '<p class="quick-empty">검색 결과가 없습니다.</p>';
        quickBox.hidden = false;
        return;
      }
      var html = res.slice(0, 5).map(function (it) {
        return (
          '<a class="quick-item" href="' + base + it.url + '" data-post-slug="' + escapeHtml(it.id) + '">' +
          '<span class="quick-chip">' + escapeHtml(it.categoryName) + "</span>" +
          '<span class="quick-title">' + highlight(it.title, toks) + "</span>" +
          '<span class="quick-date">' + escapeHtml(formatDate(it.date)) + "</span>" +
          "</a>"
        );
      }).join("");
      html +=
        '<a class="quick-more" href="' + base + "search.html?q=" + encodeURIComponent(query) +
        '">전체 결과 보기 (' + res.length + "건) →</a>";
      quickBox.innerHTML = html;
      quickBox.hidden = false;
    });
  }

  if (searchInput && quickBox) {
    searchInput.addEventListener("input", function () {
      window.clearTimeout(quickTimer);
      var v = searchInput.value;
      quickTimer = window.setTimeout(function () { renderQuick(v); }, 120);
    });
    searchInput.addEventListener("focus", function () {
      if (searchInput.value.trim()) renderQuick(searchInput.value);
    });
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".search-wrap")) hideQuick();
    });
  }

  /* ------------------------------------------------ 검색 결과 페이지 */
  var resultsBox = document.getElementById("search-results");
  if (resultsBox) {
    var params = new URLSearchParams(window.location.search);
    var q = (params.get("q") || "").trim();
    var summary = document.getElementById("search-summary");
    if (searchInput && q) searchInput.value = q;

    if (!q) {
      if (summary) summary.textContent = "검색어를 입력해 주세요. 예: 실손, 재가입, 화재, 벌금";
    } else {
      Promise.all([loadIndex(), fetchHiddenSlugs()]).then(function (pair) {
        var items = pair[0] || [];
        var hiddenSet = hiddenSlugSet(pair[1]);
        var toks = tokensOf(q);
        var res = sortResults(items.filter(function (it) {
          return !hiddenSet[String(it.id)] && matches(it, toks);
        }), toks);
        if (summary) {
          summary.innerHTML =
            "‘<strong>" + escapeHtml(q) + "</strong>’ 검색 결과 <strong>" + res.length + "</strong>건";
        }
        if (!res.length) {
          resultsBox.innerHTML =
            '<div class="empty-state"><p>검색 결과가 없습니다.</p>' +
            '<p class="empty-sub">다른 검색어로 찾아보세요. 예: 실손, 재가입, 화재, 벌금</p></div>';
          return;
        }
        resultsBox.innerHTML =
          '<ol class="post-list">' +
          res.map(function (it) {
            return (
              '<li class="post-card" data-post-slug="' + escapeHtml(it.id) + '" data-category="' + escapeHtml(it.category) + '">' +
              '<div class="post-card-top">' +
              '<a class="chip" href="' + base + "category/" + it.category + '.html">' + escapeHtml(it.categoryName) + "</a>" +
              '<time class="date" datetime="' + escapeHtml(it.date) + '">' + escapeHtml(formatDate(it.date)) + "</time>" +
              "</div>" +
              '<h3 class="post-card-title"><a href="' + base + it.url + '">' + highlight(it.title, toks) + "</a></h3>" +
              '<p class="post-card-excerpt">' + highlight(it.excerpt, toks) + "</p>" +
              "</li>"
            );
          }).join("") +
          "</ol>";
      });
    }
  }

  /* ------------------------------------------------ 숨김 글 가리기 (아카이브 · 카테고리 · 최근 글) */
  if (apiEnabled) {
    fetchHiddenSlugs().then(applyHiddenToPage);
  }

  /* ------------------------------------------------ 공유 · PDF 저장 */
  var shareButton = document.querySelector("[data-share-button]");
  var shareStatus = document.querySelector("[data-share-status]");
  var printButton = document.querySelector("[data-print-button]");
  var shareStatusTimer = null;

  function showShareStatus(text) {
    if (!shareStatus) return;
    shareStatus.textContent = text;
    window.clearTimeout(shareStatusTimer);
    shareStatusTimer = window.setTimeout(function () {
      if (shareStatus.textContent === text) shareStatus.textContent = "";
    }, 4000);
  }
  function legacyCopy(text) {
    var ta = document.createElement("textarea");
    ta.value = text;
    ta.setAttribute("readonly", "");
    ta.style.position = "fixed";
    ta.style.top = "-1000px";
    ta.style.opacity = "0";
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    if (ok) showShareStatus("링크가 복사되었어요");
    else showShareStatus("주소를 복사할 수 없습니다. 주소창의 링크를 복사해 주세요.");
  }
  function copyPageUrl() {
    var url = window.location.href;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).then(function () {
        showShareStatus("링크가 복사되었어요");
      }).catch(function () {
        legacyCopy(url);
      });
    } else {
      legacyCopy(url);
    }
  }
  if (shareButton) {
    shareButton.addEventListener("click", function () {
      if (navigator.share) {
        navigator.share({ title: document.title, url: window.location.href }).catch(function (err) {
          if (err && err.name === "AbortError") return;
          copyPageUrl();
        });
      } else {
        copyPageUrl();
      }
    });
  }
  if (printButton) {
    printButton.addEventListener("click", function () {
      window.print();
    });
  }

  /* ------------------------------------------------ 좋아요 · 댓글 */
  var engagementSection = document.querySelector(".post-engagement");
  if (engagementSection) initEngagement(engagementSection);

  function initEngagement(section) {
    var slug = section.getAttribute("data-post-slug") || "";
    var likeBtn = section.querySelector("[data-like-button]");
    var likeCountEl = section.querySelector("[data-like-count]");
    var commentsSection = section.querySelector(".comments-section");
    var form = section.querySelector("[data-comment-form]");
    var formMessageEl = section.querySelector("[data-form-message]");
    var listEl = section.querySelector("[data-comment-list]");
    var statusEl = section.querySelector("[data-comments-status]");
    var countEl = section.querySelector("[data-comment-count]");
    var adminPanel = document.querySelector("[data-admin-panel]");

    var likeCount = 0;
    var comments = [];
    var adminPw = ""; /* 답글 쓰기 모드에서만, 이 화면의 메모리에만 보관합니다. */
    var likeKey = "jungpro_liked_" + slug;

    function readLiked() {
      try { return window.localStorage.getItem(likeKey) === "1"; } catch (e) { return false; }
    }
    function writeLiked(liked) {
      try {
        if (liked) window.localStorage.setItem(likeKey, "1");
        else window.localStorage.removeItem(likeKey);
      } catch (e) { /* 저장소를 쓸 수 없으면 이번 화면에서만 유지 */ }
    }
    function setLikeUI(count, liked) {
      likeCount = Math.max(0, Number(count) || 0);
      if (likeCountEl) likeCountEl.textContent = String(likeCount);
      if (!likeBtn) return;
      likeBtn.classList.toggle("is-liked", !!liked);
      likeBtn.setAttribute("aria-pressed", liked ? "true" : "false");
      likeBtn.setAttribute("aria-label", liked ? "이 글에 좋아요 취소" : "이 글에 좋아요");
    }
    function setStatus(text, isError) {
      if (!statusEl) return;
      statusEl.textContent = text || "";
      statusEl.classList.toggle("is-error", !!isError);
    }
    function setFormMessage(text, isError) {
      if (!formMessageEl) return;
      formMessageEl.textContent = text || "";
      formMessageEl.classList.toggle("is-error", !!isError);
    }
    function formatDateTime(iso) {
      var d = new Date(iso);
      if (!iso || isNaN(d.getTime())) return String(iso || "");
      var hh = String(d.getHours());
      var mm = String(d.getMinutes());
      if (hh.length < 2) hh = "0" + hh;
      if (mm.length < 2) mm = "0" + mm;
      return d.getFullYear() + ". " + (d.getMonth() + 1) + ". " + d.getDate() + ". " + hh + ":" + mm;
    }

    /* -------- 서버 통신 (POST 는 CORS preflight 회피를 위해 text/plain 으로 전송) -------- */
    function apiGet() {
      var sep = apiUrl.indexOf("?") === -1 ? "?" : "&";
      return fetch(apiUrl + sep + "slug=" + encodeURIComponent(slug), {
        method: "GET",
        cache: "no-store"
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }
    function apiPost(payload) {
      return fetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify(payload),
        redirect: "follow"
      }).then(function (res) {
        if (!res.ok) throw new Error("HTTP " + res.status);
        return res.json();
      });
    }

    /* -------- 댓글 렌더링 (사용자 입력은 textContent 로만 넣어 XSS 방지) -------- */
    function renderComments() {
      if (!listEl) return;
      listEl.innerHTML = "";
      if (countEl) countEl.textContent = String(comments.length);
      if (!comments.length) {
        var empty = document.createElement("li");
        empty.className = "comment-empty";
        empty.textContent = "아직 댓글이 없습니다. 첫 댓글을 남겨 보세요.";
        listEl.appendChild(empty);
        return;
      }
      comments.forEach(function (c) { listEl.appendChild(buildCommentItem(c)); });
    }

    function textSpan(className, text) {
      var el = document.createElement("span");
      el.className = className;
      el.textContent = text;
      return el;
    }

    function buildCommentItem(comment) {
      var locked = !!comment.secret && !comment.unlocked;
      var li = document.createElement("li");
      li.className = "comment-item" + (comment.secret ? " is-secret" : "");
      li.setAttribute("data-comment-id", String(comment.id || ""));

      var head = document.createElement("div");
      head.className = "comment-item-head";
      head.appendChild(textSpan("comment-author", locked ? "🔒 비밀 댓글" : String(comment.author || "")));
      if (comment.secret && !locked) head.appendChild(textSpan("comment-secret-badge", "🔒 비밀 댓글"));
      head.appendChild(textSpan("comment-date", formatDateTime(comment.created_at)));
      if (comment.updated_at && comment.created_at && String(comment.updated_at) !== String(comment.created_at)) {
        head.appendChild(textSpan("comment-edited", "(수정됨)"));
      }

      var actions = document.createElement("div");
      actions.className = "comment-actions";
      var editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "comment-action-btn";
      editBtn.textContent = "수정";
      var delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "comment-action-btn is-danger";
      delBtn.textContent = "삭제";
      if (locked) {
        var viewBtn = document.createElement("button");
        viewBtn.type = "button";
        viewBtn.className = "comment-action-btn";
        viewBtn.textContent = "내용 보기";
        viewBtn.addEventListener("click", function () { openInline(inline, comment, "view"); });
        actions.appendChild(viewBtn);
      } else if (comment.editable !== false || adminPw || adminDevice) {
        /* 비밀번호 없이 남긴 댓글은 관리자만 수정·삭제할 수 있습니다. */
        actions.appendChild(editBtn);
        actions.appendChild(delBtn);
      }
      head.appendChild(actions);
      li.appendChild(head);

      var contentEl = document.createElement("p");
      contentEl.className = "comment-content" + (locked ? " is-locked" : "");
      contentEl.textContent = locked ? "작성자와 관리자만 볼 수 있는 댓글입니다." : String(comment.content || "");
      li.appendChild(contentEl);

      var inline = document.createElement("div");
      inline.className = "comment-inline";
      if (locked && comment.has_reply) {
        contentEl.textContent += " 답글이 달렸습니다.";
      }
      if (!locked && comment.reply) {
        var replyBox = document.createElement("div");
        replyBox.className = "comment-reply";
        var replyHead = document.createElement("div");
        replyHead.className = "comment-item-head";
        replyHead.appendChild(textSpan("comment-author", section.getAttribute("data-reply-name") || "정프로"));
        replyHead.appendChild(textSpan("comment-date", formatDateTime(comment.reply_at)));
        replyBox.appendChild(replyHead);
        var replyText = document.createElement("p");
        replyText.className = "comment-content";
        replyText.textContent = String(comment.reply);
        replyBox.appendChild(replyText);
        li.appendChild(replyBox);
      }
      if (adminPw) {
        var replyBtn = document.createElement("button");
        replyBtn.type = "button";
        replyBtn.className = "comment-action-btn is-reply";
        replyBtn.textContent = comment.reply ? "답글 수정" : "답글";
        replyBtn.addEventListener("click", function () { openReply(inline, comment); });
        actions.insertBefore(replyBtn, actions.firstChild);
      }
      inline.hidden = true;
      li.appendChild(inline);

      editBtn.addEventListener("click", function () { openInline(inline, comment, "edit"); });
      delBtn.addEventListener("click", function () { openInline(inline, comment, "delete"); });

      return li;
    }

    function closeInlineBoxes() {
      if (!listEl) return;
      Array.prototype.forEach.call(listEl.querySelectorAll(".comment-inline"), function (box) {
        box.hidden = true;
        box.innerHTML = "";
      });
    }

    function openReply(box, comment) {
      closeInlineBoxes();
      box.hidden = false;
      var ta = document.createElement("textarea");
      ta.rows = 4;
      ta.maxLength = 2000;
      ta.value = String(comment.reply || "");
      ta.placeholder = comment.secret ? "이 답글은 작성자와 관리자만 볼 수 있습니다." : "이 답글은 모든 방문자에게 보입니다.";
      ta.setAttribute("aria-label", "답글 내용");
      box.appendChild(ta);

      var row = document.createElement("div");
      row.className = "comment-inline-actions";
      var msg = document.createElement("p");
      msg.className = "comment-inline-msg";
      msg.setAttribute("role", "status");
      row.appendChild(msg);

      function send(text) {
        Array.prototype.forEach.call(row.querySelectorAll("button"), function (b) { b.disabled = true; });
        apiPost({ action: "replyComment", id: comment.id, password: adminPw, reply: text }).then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "답글을 저장하지 못했습니다.");
          return refreshComments();
        }).catch(function (err) {
          msg.textContent = (err && err.message) ? err.message : "답글을 저장하지 못했습니다.";
          Array.prototype.forEach.call(row.querySelectorAll("button"), function (b) { b.disabled = false; });
        });
      }
      function button(label, cls, onClick) {
        var b = document.createElement("button");
        b.type = "button";
        b.className = cls;
        b.textContent = label;
        b.addEventListener("click", onClick);
        row.appendChild(b);
      }
      button("취소", "comment-action-btn", closeInlineBoxes);
      if (comment.reply) button("답글 삭제", "comment-action-btn is-danger", function () { send(""); });
      button("답글 저장", "comment-confirm-btn", function () {
        var text = ta.value.trim();
        if (!text) { msg.textContent = "답글 내용을 입력해 주세요."; ta.focus(); return; }
        send(text);
      });
      box.appendChild(row);
      ta.focus();
    }

    function openInline(box, comment, mode) {
      closeInlineBoxes();
      box.hidden = false;
      box.innerHTML = "";

      var msg = document.createElement("p");
      msg.className = "comment-inline-msg";
      msg.setAttribute("role", "status");

      var textarea = null;
      if (mode === "edit") {
        textarea = document.createElement("textarea");
        textarea.rows = 3;
        textarea.maxLength = 2000;
        textarea.value = String(comment.content || "");
        textarea.setAttribute("aria-label", "댓글 수정 내용");
        box.appendChild(textarea);
      } else {
        var ask = document.createElement("p");
        ask.className = "comment-inline-text";
        ask.textContent = mode === "view"
          ? "댓글을 쓸 때 입력한 비밀번호를 넣어 주세요."
          : "이 댓글을 삭제하시겠습니까? 비밀번호를 입력해 주세요.";
        box.appendChild(ask);
      }

      var pwInput = document.createElement("input");
      pwInput.type = "password";
      pwInput.maxLength = 100;
      pwInput.placeholder = "작성자(또는 관리자) 비밀번호";
      pwInput.autocomplete = "current-password";
      pwInput.setAttribute("aria-label", "비밀번호");
      box.appendChild(pwInput);

      var row = document.createElement("div");
      row.className = "comment-inline-actions";
      row.appendChild(msg);

      var cancelBtn = document.createElement("button");
      cancelBtn.type = "button";
      cancelBtn.className = "comment-action-btn";
      cancelBtn.textContent = "취소";
      cancelBtn.addEventListener("click", function () {
        box.hidden = true;
        box.innerHTML = "";
      });

      var confirmBtn = document.createElement("button");
      confirmBtn.type = "button";
      confirmBtn.className = "comment-confirm-btn" + (mode === "delete" ? " is-danger" : "");
      confirmBtn.textContent = mode === "edit" ? "수정 저장" : (mode === "view" ? "확인" : "삭제");

      row.appendChild(cancelBtn);
      row.appendChild(confirmBtn);
      box.appendChild(row);

      confirmBtn.addEventListener("click", function () {
        var password = pwInput.value;
        var content = textarea ? textarea.value.trim() : "";
        if (!password) { msg.textContent = "비밀번호를 입력해 주세요."; pwInput.focus(); return; }
        if (mode === "edit" && !content) {
          msg.textContent = "댓글 내용을 입력해 주세요.";
          textarea.focus();
          return;
        }
        if (!apiUrl) {
          msg.textContent = "로컬 미리보기 모드에서는 저장할 수 없습니다.";
          return;
        }

        confirmBtn.disabled = true;
        cancelBtn.disabled = true;
        msg.textContent = "";

        var payload = mode === "edit"
          ? { action: "editComment", id: comment.id, password: password, content: content }
          : { action: mode === "view" ? "viewComment" : "deleteComment", id: comment.id, password: password };

        apiPost(payload).then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "처리에 실패했습니다.");
          if (mode === "view") {
            /* 확인한 내용은 이 화면에만 두고 저장하지 않습니다. 새로고침하면 다시 잠깁니다. */
            comments = comments.map(function (c) {
              if (String(c.id) !== String(comment.id)) return c;
              var opened = res.comment;
              opened.unlocked = true;
              return opened;
            });
            renderComments();
            return;
          }
          setStatus("", false);
          refreshComments();
        }).catch(function (err) {
          msg.textContent = (err && err.message) ? err.message : "처리에 실패했습니다.";
          confirmBtn.disabled = false;
          cancelBtn.disabled = false;
        });
      });

      if (textarea) textarea.focus(); else pwInput.focus();
    }

    /* 서버(Code.gs)가 비밀 댓글을 지원할 때만 선택 칸을 보여 줍니다.
       지원하지 않는 서버에서는 비밀 댓글이 공개로 저장될 수 있기 때문입니다. */
    var optionalPassword = false;
    function passwordRequired() {
      return !optionalPassword || !!(form && form.elements.secret && form.elements.secret.checked);
    }
    /* 비밀번호는 비밀 댓글일 때만 필수입니다. (서버가 지원하지 않으면 늘 필수) */
    function updatePasswordField() {
      if (!form) return;
      var el = form.elements.password;
      var need = passwordRequired();
      el.required = need;
      el.placeholder = !need ? "선택: 나중에 수정·삭제할 때 사용"
        : optionalPassword ? "비밀 댓글을 다시 볼 때 사용 (필수)" : "수정·삭제할 때 사용 (필수)";
    }
    if (form && form.elements.secret) form.elements.secret.addEventListener("change", updatePasswordField);

    function applyFeatures(res) {
      optionalPassword = !!(res && res.features && res.features.optionalPassword === true);
      updatePasswordField();
      var field = form ? form.querySelector("[data-secret-field]") : null;
      if (field) field.hidden = !(res && res.features && res.features.secretComments === true);
      if (adminReplyBtn) adminReplyBtn.hidden = !(res && res.features && res.features.replies === true);
    }

    function refreshComments() {
      var request = adminPw ? apiPost({ action: "adminComments", slug: slug, password: adminPw }) : apiGet();
      return request.then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || "댓글을 불러오지 못했습니다.");
        comments = Array.isArray(res.comments) ? res.comments : [];
        if (adminPw) comments.forEach(function (c) { c.unlocked = true; });
        renderComments();
        setStatus("", false);
      }).catch(function (err) {
        setStatus((err && err.message) ? err.message : "댓글을 불러오지 못했습니다.", true);
      });
    }

    function loadFromServer() {
      setStatus("댓글을 불러오는 중…", false);
      apiGet().then(function (res) {
        if (!res || !res.ok) throw new Error((res && res.error) || "댓글을 불러오지 못했습니다.");
        setLikeUI(Number(res.likes) || 0, readLiked());
        applyFeatures(res);
        comments = Array.isArray(res.comments) ? res.comments : [];
        renderComments();
        setStatus("", false);
        applyHiddenState(!!res.hidden);
      }).catch(function (err) {
        setLikeUI(0, readLiked());
        setStatus((err && err.message) ? err.message : "댓글을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.", true);
      });
    }

    /* -------- 좋아요 버튼: localStorage 토글 + 낙관적 업데이트 + 서버 동기화 -------- */
    if (likeBtn) {
      likeBtn.addEventListener("click", function () {
        if (likeBtn.disabled) return;
        var likedBefore = readLiked();
        var nextLiked = !likedBefore;
        var delta = nextLiked ? 1 : -1;
        var prevCount = likeCount;

        writeLiked(nextLiked);
        setLikeUI(likeCount + delta, nextLiked);

        if (!apiUrl) return; // 로컬 미리보기 모드: 서버 호출 없음

        likeBtn.disabled = true;
        apiPost({ action: "like", slug: slug, delta: delta })
          .then(function (res) {
            if (!res || !res.ok) throw new Error((res && res.error) || "좋아요 처리에 실패했습니다.");
            setLikeUI(Number(res.likes) || 0, readLiked());
          })
          .catch(function () {
            writeLiked(likedBefore);
            setLikeUI(prevCount, likedBefore);
            setStatus("좋아요 처리에 실패했습니다. 잠시 후 다시 시도해 주세요.", true);
          })
          .then(function () { likeBtn.disabled = false; });
      });
    }

    /* -------- 댓글 작성 폼 -------- */
    if (form) {
      form.addEventListener("submit", function (e) {
        e.preventDefault();
        var authorEl = form.elements.author;
        var passwordEl = form.elements.password;
        var contentEl = form.elements.content;
        var author = authorEl.value.trim();
        var password = passwordEl.value;
        var content = contentEl.value.trim();

        if (!author) { setFormMessage("닉네임을 입력해 주세요.", true); authorEl.focus(); return; }
        if (!password && passwordRequired()) { setFormMessage("비밀번호를 입력해 주세요.", true); passwordEl.focus(); return; }
        if (!content) { setFormMessage("댓글 내용을 입력해 주세요.", true); contentEl.focus(); return; }
        if (!apiUrl) {
          setFormMessage("로컬 미리보기 모드에서는 댓글을 등록할 수 없습니다.", true);
          return;
        }

        var secretField = form.querySelector("[data-secret-field]");
        var secret = !!(secretField && !secretField.hidden && form.elements.secret.checked);

        var submitBtn = form.querySelector('button[type="submit"]');
        if (submitBtn) submitBtn.disabled = true;
        setFormMessage("등록 중…", false);

        apiPost({
          action: "addComment",
          slug: slug,
          author: author,
          password: password,
          content: content,
          secret: secret
        }).then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "댓글 등록에 실패했습니다.");
          form.reset();
          updatePasswordField();
          setFormMessage(secret ? "비밀 댓글이 등록되었습니다." : "댓글이 등록되었습니다.", false);
          refreshComments();
        }).catch(function (err) {
          setFormMessage((err && err.message) ? err.message : "댓글 등록에 실패했습니다.", true);
        }).then(function () {
          if (submitBtn) submitBtn.disabled = false;
        });
      });
    }

    /* -------- 관리자 비공개 숨김 -------- */
    var noticeEl = document.querySelector("[data-visibility-notice]");
    var adminToggle = adminPanel ? adminPanel.querySelector("[data-admin-toggle]") : null;
    var adminControls = adminPanel ? adminPanel.querySelector("[data-admin-controls]") : null;
    var adminPasswordInput = adminPanel ? adminPanel.querySelector("[data-admin-password]") : null;
    var adminHideBtn = adminPanel ? adminPanel.querySelector("[data-admin-hide]") : null;
    var adminShowBtn = adminPanel ? adminPanel.querySelector("[data-admin-show]") : null;
    var adminReplyBtn = adminPanel ? adminPanel.querySelector("[data-admin-reply]") : null;
    var adminMessage = adminPanel ? adminPanel.querySelector("[data-admin-message]") : null;
    var adminQuick = document.querySelector("[data-admin-quick]");
    var adminQuickEdit = adminQuick ? adminQuick.querySelector("[data-admin-edit]") : null;
    var adminQuickDelete = adminQuick ? adminQuick.querySelector("[data-admin-delete]") : null;
    var adminQuickVisibility = adminQuick ? adminQuick.querySelector("[data-admin-visibility]") : null;
    var adminQuickVisibilityLabel = adminQuick ? adminQuick.querySelector("[data-admin-visibility-label]") : null;
    var adminQuickVisibilityIcon = adminQuick ? adminQuick.querySelector("[data-admin-visibility-icon]") : null;
    var currentHidden = false;

    function setAdminMessage(text, isError) {
      if (!adminMessage) return;
      adminMessage.textContent = text || "";
      adminMessage.classList.toggle("is-error", !!isError);
    }
    /* 글 행동 버튼 줄의 빠른 '비공개' 버튼은 지금 상태에 따라 '공개'로 바뀝니다. */
    function applyQuickVisibilityState(hidden) {
      if (!adminQuickVisibility) return;
      adminQuickVisibility.setAttribute("aria-label", hidden ? "이 글 공개로 전환" : "이 글 비공개로 숨김");
      adminQuickVisibility.classList.toggle("is-show", !!hidden);
      if (adminQuickVisibilityLabel) adminQuickVisibilityLabel.textContent = hidden ? "공개" : "비공개";
      if (adminQuickVisibilityIcon) adminQuickVisibilityIcon.textContent = hidden ? "🔓" : "🔒";
    }
    function applyHiddenState(hidden) {
      currentHidden = !!hidden;
      var article = document.querySelector(".post");
      if (article) article.classList.toggle("is-hidden-post", currentHidden);
      if (noticeEl) noticeEl.hidden = !currentHidden;
      if (adminHideBtn) adminHideBtn.disabled = currentHidden;
      if (adminShowBtn) adminShowBtn.disabled = !currentHidden;
      if (adminQuickVisibility) adminQuickVisibility.disabled = false;
      applyQuickVisibilityState(currentHidden);
    }
    function requestVisibility(nextHidden) {
      var password = adminPasswordInput ? adminPasswordInput.value : "";
      if (!password) {
        setAdminMessage("관리자 비밀번호를 입력해 주세요.", true);
        if (adminPasswordInput) adminPasswordInput.focus();
        return;
      }
      if (adminHideBtn) adminHideBtn.disabled = true;
      if (adminShowBtn) adminShowBtn.disabled = true;
      if (adminQuickVisibility) adminQuickVisibility.disabled = true;
      setAdminMessage(nextHidden ? "비공개로 전환하는 중…" : "공개로 전환하는 중…", false);

      apiPost({ action: "setVisibility", slug: slug, hidden: nextHidden, password: password })
        .then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "상태를 변경하지 못했습니다.");
          applyHiddenState(!!res.hidden);
          resetHiddenSlugs();
          if (adminPasswordInput) adminPasswordInput.value = "";
          setAdminMessage(res.hidden ? "이 글을 비공개로 숨겼습니다." : "이 글을 공개로 전환했습니다.", false);
        })
        .catch(function (err) {
          if (adminHideBtn) adminHideBtn.disabled = currentHidden;
          if (adminShowBtn) adminShowBtn.disabled = !currentHidden;
          if (adminQuickVisibility) adminQuickVisibility.disabled = false;
          setAdminMessage((err && err.message) ? err.message : "상태를 변경하지 못했습니다.", true);
        });
    }
    if (adminToggle && adminControls) {
      adminToggle.addEventListener("click", function () {
        var willOpen = adminControls.hidden;
        adminControls.hidden = !willOpen;
        adminToggle.setAttribute("aria-expanded", willOpen ? "true" : "false");
        setAdminMessage("", false);
        if (willOpen && adminPasswordInput) adminPasswordInput.focus();
      });
    }
    if (adminReplyBtn) {
      adminReplyBtn.addEventListener("click", function () {
        var password = adminPasswordInput ? adminPasswordInput.value : "";
        if (!password) {
          setAdminMessage("관리자 비밀번호를 입력해 주세요.", true);
          if (adminPasswordInput) adminPasswordInput.focus();
          return;
        }
        adminReplyBtn.disabled = true;
        setAdminMessage("댓글을 불러오는 중…", false);
        apiPost({ action: "adminComments", slug: slug, password: password }).then(function (res) {
          if (!res || !res.ok) throw new Error((res && res.error) || "댓글을 불러오지 못했습니다.");
          adminPw = password;
          if (adminPasswordInput) adminPasswordInput.value = "";
          comments = Array.isArray(res.comments) ? res.comments : [];
          comments.forEach(function (c) { c.unlocked = true; });
          renderComments();
          setAdminMessage("각 댓글의 '답글'을 눌러 주세요. 새로고침하면 관리자 모드가 끝납니다.", false);
          if (commentsSection) commentsSection.scrollIntoView({ block: "start" });
        }).catch(function (err) {
          setAdminMessage((err && err.message) ? err.message : "댓글을 불러오지 못했습니다.", true);
        }).then(function () { adminReplyBtn.disabled = false; });
      });
    }
    if (adminHideBtn) adminHideBtn.addEventListener("click", function () { requestVisibility(true); });
    if (adminShowBtn) adminShowBtn.addEventListener("click", function () { requestVisibility(false); });
    if (adminPasswordInput) {
      /* 비밀번호를 누르고 Enter 를 치면 지금 상태의 반대로 전환합니다. */
      adminPasswordInput.addEventListener("keydown", function (e) {
        if (e.key !== "Enter") return;
        e.preventDefault();
        requestVisibility(!currentHidden);
      });
    }

    /* -------- 관리자 전용 빠른 버튼 (수정 · 비공개 · 삭제) --------
       #admin 을 켠 기기에서만 보이고, 일반 방문자 화면에는 주소도 버튼도 남기지 않습니다. */
    function adminPostFileUrl(action) {
      return SOURCE_REPO_URL + action + "/main/content/posts/" + encodeURIComponent(slug) + ".md";
    }
    function revealAdminControls(message) {
      if (adminControls && adminControls.hidden) {
        adminControls.hidden = false;
        if (adminToggle) adminToggle.setAttribute("aria-expanded", "true");
      }
      setAdminMessage(message, false);
      if (adminPanel && adminPanel.scrollIntoView) adminPanel.scrollIntoView({ block: "center" });
      if (adminPasswordInput) adminPasswordInput.focus({ preventScroll: true });
    }
    if (adminQuickVisibility) {
      adminQuickVisibility.addEventListener("click", function () {
        if (!apiEnabled) return;
        /* 관리자 비밀번호가 이미 입력돼 있으면 곧바로 전환하고, 없으면 관리자 설정을 열어 비밀번호를 받습니다. */
        if (adminPasswordInput && !adminPasswordInput.value && adminPw) adminPasswordInput.value = adminPw;
        if (adminPasswordInput && adminPasswordInput.value) {
          requestVisibility(!currentHidden);
          return;
        }
        revealAdminControls(currentHidden
          ? "관리자 비밀번호를 입력하고 Enter 를 누르면 이 글을 공개로 전환합니다."
          : "관리자 비밀번호를 입력하고 Enter 를 누르면 이 글을 비공개로 숨깁니다.");
      });
    }
    if (adminQuick) {
      if (adminDevice) {
        if (adminQuickEdit) adminQuickEdit.href = adminPostFileUrl("edit");
        if (adminQuickDelete) adminQuickDelete.href = adminPostFileUrl("delete");
        if (adminQuickVisibility && !apiEnabled) adminQuickVisibility.hidden = true;
        adminQuick.hidden = false;
        applyQuickVisibilityState(currentHidden);
      } else {
        adminQuick.hidden = true;
      }
    }

    /* -------- 초기화 -------- */
    if (!apiEnabled) {
      // ENGAGEMENT_API_URL 이 비어 있으면 좋아요·댓글·관리자 숨김 UI 는 숨긴 채(HTML hidden)
      // 공유·PDF 저장 버튼만 노출합니다.
      return;
    }
    if (likeBtn) likeBtn.hidden = false;
    if (commentsSection) commentsSection.hidden = false;
    if (adminPanel) adminPanel.hidden = !adminDevice;
    countView(slug);
    loadFromServer();
  }
  /* ------------------------------------------------ 큰 그림(fig-wide)은 같은 화면에서 확대하고, 다시 누르면 닫는다
     링크(a)로 만들면 삼성 인터넷이 새 창(팝업)으로도 열려고 하므로 button 을 쓴다. */
  var zoomBox = null;
  var zoomFrom = null;
  var zoomClosedAt = 0;
  function closeZoom(fromBack) {
    if (!zoomBox) return;
    zoomBox.remove();
    zoomBox = null;
    zoomClosedAt = Date.now();
    root.classList.remove("is-zoomed");
    if (zoomFrom) zoomFrom.focus({ preventScroll: true });
    // 뒤로 가기로 닫은 것이 아니면, 열 때 넣어 둔 기록을 치운다
    if (!fromBack && history.state && history.state.zoom) history.back();
  }
  window.addEventListener("popstate", function () { closeZoom(true); });
  document.addEventListener("keydown", function (e) {
    if (!zoomBox) return;
    if (e.key === "Escape") closeZoom(false);
    if (e.key === "Tab") { e.preventDefault(); zoomBox.querySelector("button").focus(); }
  });
  document.querySelectorAll(".post-body .zoom-open").forEach(function (opener) {
    var thumb = opener.querySelector("img");
    if (!thumb) return;
    opener.addEventListener("click", function () {
      if (zoomBox || Date.now() - zoomClosedAt < 400) return;
      zoomFrom = opener;
      zoomBox = document.createElement("div");
      zoomBox.className = "zoom-box";
      zoomBox.setAttribute("role", "dialog");
      zoomBox.setAttribute("aria-modal", "true");
      zoomBox.setAttribute("aria-label", "크게 보기");
      var img = document.createElement("img");
      img.src = thumb.src;
      img.alt = thumb.alt;
      var close = document.createElement("button");
      close.type = "button";
      close.className = "zoom-close";
      close.setAttribute("aria-label", "닫기");
      close.textContent = "×";
      zoomBox.appendChild(img);
      zoomBox.appendChild(close);
      zoomBox.addEventListener("click", function (e) {
        e.preventDefault();
        e.stopPropagation();
        closeZoom(false);
      });
      document.body.appendChild(zoomBox);
      root.classList.add("is-zoomed");
      close.focus({ preventScroll: true });
      history.pushState({ zoom: true }, "");  // 휴대폰의 뒤로 가기로도 닫히게 한다
    });
  });

  /* ------------------------------------------------ 인쇄·PDF에서는 접어 둔 표를 펼친다 */
  let openedForPrint = [];
  window.addEventListener("beforeprint", function () {
    openedForPrint = Array.from(document.querySelectorAll(".post-body details:not([open])"));
    openedForPrint.forEach(function (d) { d.open = true; });
  });
  window.addEventListener("afterprint", function () {
    openedForPrint.forEach(function (d) { d.open = false; });
    openedForPrint = [];
  });
})();
