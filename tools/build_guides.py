#!/usr/bin/env python3
"""guides-src/*.md -> guide/<slug>.html, guide/index.html, sitemap.xml, llms.txt

소스 형식 (맨 위 메타 + 간단한 마크다운):
    title: 글 제목(쪽 안 큰 제목)
    seotitle: 검색 결과 제목 — 사람들이 찾는 말을 앞에 (없으면 title)
    description: 검색 결과에 보일 한두 문장 — 120자 안, 쪽마다 다르게
    date: 2026-11-01            (처음 올린 날)
    modified: 2026-12-06        (글을 고친 날 — 고칠 때마다 바꿈. 사이트맵 lastmod·Article dateModified 에 그대로 들어감)
    ---
    ## 소제목
    문단...
    - 목록
표준 라이브러리만 씁니다. 실행: python3 tools/build_guides.py
"""
import html, json, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
SITE = "https://www.ecolever.co.kr"
SRC, OUT = ROOT / "guides-src", ROOT / "guide"

def inline(t):
    t = html.escape(t)
    t = re.sub(r"\*\*(.+?)\*\*", r"<b>\1</b>", t)
    return re.sub(r"\[(.+?)\]\((https?://[^)\s]+|/[^)\s]*|#[^)\s]*)\)", r'<a href="\2">\1</a>', t)

def md(body):
    out, para, lst = [], [], []
    def flush():
        if para: out.append("<p>" + inline(" ".join(para)) + "</p>"); para.clear()
        if lst: out.append("<ul>" + "".join("<li>" + inline(x) + "</li>" for x in lst) + "</ul>"); lst.clear()
    for line in body.splitlines():
        s = line.strip()
        if not s: flush()
        elif s.startswith("### "): flush(); out.append("<h3>" + inline(s[4:]) + "</h3>")
        elif s.startswith("## "): flush(); out.append("<h2>" + inline(s[3:]) + "</h2>")
        elif s.startswith("- "):
            if para: flush()
            lst.append(s[2:])
        else:
            if lst: flush()
            para.append(s)
    flush()
    return "\n".join(out)

def parse(p):
    head, _, body = p.read_text(encoding="utf-8").partition("\n---\n")
    meta = dict(l.split(":", 1) for l in head.splitlines() if ":" in l)
    meta = {k.strip(): v.strip() for k, v in meta.items()}
    meta["slug"], meta["body"] = p.stem, body
    meta.setdefault("seotitle", meta["title"]); meta.setdefault("modified", meta.get("date", ""))
    return meta

HEAD = """<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<script async src="https://www.googletagmanager.com/gtag/js?id=G-85K19J7B8D"></script>
<script>window.dataLayer=window.dataLayer||[];function gtag(){{dataLayer.push(arguments);}}gtag('js',new Date());/(^|\\.)ecolever\\.co\\.kr$/.test(location.hostname)&&!navigator.webdriver&&gtag('config','G-85K19J7B8D');</script><script src="/js/ev.js?v=20261217a" defer></script><script src="/js/pv.js?v=20261129" defer></script>
<title>{doctitle} | ECOLEVER 에코레버</title>
<meta name="description" content="{desc}">
<link rel="canonical" href="{url}">
<meta property="og:type" content="{ogtype}">
<meta property="og:site_name" content="ECOLEVER 에코레버">
<meta property="og:title" content="{doctitle}">
<meta property="og:description" content="{desc}">
<meta property="og:url" content="{url}">
<meta property="og:image" content="{site}/imgs/see-carry.jpg">
<link rel="icon" type="image/svg+xml" href="/imgs/ecolever-symbol.svg">
<link rel="icon" type="image/png" sizes="64x64" href="/imgs/favicon.png">
<link rel="apple-touch-icon" href="/imgs/apple-touch-icon.png">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/static/pretendard.css">
<link rel="stylesheet" href="/css/style.css?v=20261217c">
<link rel="stylesheet" href="/css/guide.css?v=20261215a">
{ld}
</head>
<body>
<!-- 본 사이트(index.html)와 같은 머리: 어느 화면에서든 에코레버 로고·메뉴·전화·주문 문의가 보이게 -->
<header class="masthead">
  <div class="wrap">
    <div class="masthead-top">
      <a class="brand-id" href="/" aria-label="ECOLEVER 첫 화면">
        <img class="eco-logo" src="/imgs/ecolever-logo.svg" width="153" height="44" alt="ECOLEVER 에코레버">
      </a>
      <a href="tel:02-6368-9989" class="masthead-tel"><svg class="ico-tel" viewBox="0 0 24 24" width="1em" height="1em" role="img" aria-label="전화" focusable="false"><path d="M6.8 3.6h2.5l1.3 3.8-1.8 1.2a11.5 11.5 0 0 0 6.6 6.6l1.2-1.8 3.8 1.3v2.5a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.8 5.8a2 2 0 0 1 2-2.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>02-6368-9989</a>
    </div>
    <nav class="nav-jump" aria-label="페이지 메뉴">
      <a href="/#products">칼라 고르기</a>
      <a href="/#trust">서류</a>
      <a href="/#videos">영상</a>
      <a href="/#inquiry">문의</a>
      <a href="/guide/what-is-ecolever.html" class="nav-story"><span class="ns-long">에코레버란?</span><span class="ns-short">소개</span></a>
    </nav>
  </div>
</header>
<main class="wrap g-main">
"""
# 12/15 대표님 "모바일이면 한눈에": 360×740 첫 화면에 무엇(단체 에코백 50개부터)·제품 사진·견적 버튼
G_FIRST = """<div class="g-first"><img src="/imgs/real-carry-800.webp" width="640" height="800" alt="에코백을 어깨에 멘 모습"><div><p>단체 에코백 · 50개부터</p><a href="/#inquiry" class="btn btn-moss" data-cta="guide-first">무료 견적 받기</a></div></div>
"""

FOOT = """
<aside class="g-box">
  <b>에코레버 — 일회용 봉투 대신 다시 쓰는 에코백</b>
  <p>원단 면 85.2% · 황마 10.9% · 레이온 3.9%(FITI 시험성적서) · 최소주문 50개 (로고 인쇄도 100장부터 문의) · 제품 사진·시험성적서 바로 제공 · 여성기업 확인서 · 견적서·세금계산서 발행</p>
  <a href="/#inquiry" class="btn btn-moss">무료 견적 받기</a> <a href="tel:02-6368-9989" class="btn btn-outline">전화 02-6368-9989</a>
</aside>
</main>
<!-- 본 사이트와 같은 바닥글 -->
<footer class="site-footer">
  <div class="wrap">
    <div class="footer-grid">
      <div class="footer-brand">
        <p class="footer-tagline"><b>ECOLEVER 에코레버</b><br>행사에서 나눠주고, 일상에서 다시 들게 되는 에코백</p>
        <a href="/#inquiry" class="btn btn-moss">무료 견적 받기</a>
      </div>
      <nav class="footer-col" aria-label="바닥글 메뉴">
        <h5>바로가기</h5>
        <div class="footer-links">
          <a href="/#products">칼라·주문</a>
          <a href="/#why">왜 주트인가</a>
          <a href="/#trust">서류·절차</a>
          <a href="/#faq">자주 묻는 질문</a>
          <a href="/guide/">대량 구매 가이드</a>
          <a href="https://www.gmadang.com/" rel="noopener">지마당(계열 서비스)</a>
          <a href="https://www.gmadang.com/rnk/" rel="noopener">회사 소개</a>
          <a href="/#privacyBox">개인정보 수집·이용 안내</a>
        </div>
      </nav>
      <div class="footer-col">
        <h5>고객센터</h5>
        <a class="footer-tel" href="tel:02-6368-9989">02-6368-9989</a>
        <a href="mailto:knox@ecolever.co.kr">knox@ecolever.co.kr</a>
      </div>
      <div class="footer-col footer-biz">
        <h5>사업자 정보</h5>
        <span>(주)알앤케이그린월드</span>
        <span>대표 김국화</span>
        <span>사업자등록번호 522-87-02135</span>
        <span>통신판매업신고 제2026-서울동작-1021호</span>
        <span>주소 서울특별시 동작구 성대로25길 11 <i>(상도동 198-47 루나포레)</i></span>
      </div>
    </div>
    <div class="footer-bottom">
      <span>© 2026 (주)알앤케이그린월드. All rights reserved.</span>
    </div>
  </div>
</footer>

<nav class="mobile-cta" aria-label="빠른 문의">
  <a href="/#products" class="mobile-cta-quote">칼라 고르고 견적</a>
  <a href="tel:02-6368-9989" class="mobile-cta-call"><svg class="ico-tel" viewBox="0 0 24 24" width="1em" height="1em" aria-hidden="true" focusable="false"><path d="M6.8 3.6h2.5l1.3 3.8-1.8 1.2a11.5 11.5 0 0 0 6.6 6.6l1.2-1.8 3.8 1.3v2.5a2 2 0 0 1-2.2 2A16.6 16.6 0 0 1 4.8 5.8a2 2 0 0 1 2-2.2z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>전화하기</a>
</nav>

<button type="button" id="toTopBtn" class="to-top-btn" aria-label="맨 위로">↑</button>
<script src="/js/cta-dedupe.js?v=20261215c" defer></script>
<script>(function(){var b=document.getElementById('toTopBtn');function u(){var f=document.querySelector('.site-footer');b.classList.toggle('show',window.scrollY>700&&!(f&&f.getBoundingClientRect().top<window.innerHeight-40));}u();window.addEventListener('scroll',u,{passive:true});b.addEventListener('click',function(){window.scrollTo({top:0,behavior:'smooth'});});})();</script>
</body>
</html>
"""

# 가이드 목록(/guide/)에는 글마다 설명이 이미 있어, 아래 상자의 사실 한 줄(같은 내용)을 빼고 단추만 둡니다 (총괄 12/6 '같은 사실은 한 곳에만')
GBOX_FACTS = '  <p>원단 면 85.2% · 황마 10.9% · 레이온 3.9%(FITI 시험성적서) · 최소주문 50개 (로고 인쇄도 100장부터 문의) · 제품 사진·시험성적서 바로 제공 · 여성기업 확인서 · 견적서·세금계산서 발행</p>\n'
assert GBOX_FACTS in FOOT
FOOT_INDEX = FOOT.replace(GBOX_FACTS, "").replace('<aside class="g-box">', '<aside class="g-box g-box-short">')
DATE_RE = re.compile(r'"date(Published|Modified)": ?"(\d{4}-\d\d-\d\d)"')

def page_dates(path):
    """손으로 만든 쪽(index.html·용도별·faq)의 구조화 데이터에 적힌 처음 올린 날·고친 날"""
    d = dict(DATE_RE.findall(path.read_text(encoding="utf-8")))
    return d.get("Published"), d.get("Modified")

def ldjson(o):
    return '<script type="application/ld+json">' + json.dumps(o, ensure_ascii=False) + "</script>"

# 용도별 안내(정적 페이지 guide/<slug>.html, 이 스크립트가 만들지 않음): 사이트맵·llms.txt·가이드 목록에만 넣습니다
USES = [
    ("for-public-agency", "공공기관·지자체 행사용 에코백 — 수량·서류·인쇄 안내", "공공기관·지자체 행사 에코백 구매 안내. 로고 인쇄 없이 50개부터, 기관 로고 인쇄도 100장부터 문의. 여성기업 확인서·FITI 시험성적서·견적서·세금계산서를 드립니다."),
    ("for-school-academy", "학교·학원 행사용 에코백 — 수량·납기·인쇄 안내", "학교·학원 행사 에코백, 환경교육·체험학습·원생 선물용. 로고 인쇄 없이 50개부터, 1칼라·2칼라 고르면 그날 견적. 행정실에 낼 견적서·세금계산서를 드립니다."),
    ("for-company-promo", "기업 판촉·사내 행사용 에코백 — 수량·납기·인쇄 안내", "기업 판촉물·전시회 기념품·사내 행사 에코백. 인쇄 없는 에코백은 50개부터 칼라 고르면 그날 견적, 로고 인쇄도 100장부터 문의. ESG 자료로 FITI 시험성적서 제공."),
    ("women-business-private-contract", "공공기관 에코백 구매 안내: 여성기업 수의계약", "여성기업 수의계약 안내. 국가기관·지자체는 추정가격 1억 원 이하 물품을 여성기업과 수의계약할 수 있고, 5천만 원 이하는 견적서 1곳으로 됩니다. 근거 조문과 서류."),
    ("ceo-greeting", "대표 인사말 · 회사 소개", "에코레버를 만드는 (주)알앤케이그린월드 김국화 대표 인사말과 회사 연혁, 여성기업 확인서·상표 출원·통신판매업 신고·FITI 시험성적서를 한곳에 정리했습니다."),
]

def main():
    OUT.mkdir(exist_ok=True)
    posts = sorted((parse(p) for p in sorted(SRC.glob("*.md"), reverse=True)), key=lambda m: m.get("date", ""), reverse=True)   # 같은 날짜는 파일 이름 거꾸로(늘 같은 순서)
    for m in posts:
        url = f"{SITE}/guide/{m['slug']}.html"
        ld = ldjson({"@context": "https://schema.org", "@type": "Article", "headline": m["title"],
                     "description": m["description"], "datePublished": m["date"], "dateModified": m["modified"],
                     "inLanguage": "ko", "mainEntityOfPage": url, "image": f"{SITE}/imgs/see-carry.jpg",
                     "author": {"@type": "Organization", "name": "(주)알앤케이그린월드"},
                     "publisher": {"@type": "Organization", "name": "(주)알앤케이그린월드", "logo": {"@type": "ImageObject", "url": f"{SITE}/imgs/logo.png"}}})
        page = HEAD.format(title=html.escape(m["title"]), doctitle=html.escape(m["seotitle"]), desc=html.escape(m["description"]), url=url,
                           ogtype="article", site=SITE, ld=ld)
        page += f'<p class="g-crumb"><a href="/guide/">구매 가이드</a> · {m["date"]}</p>\n<article class="g-art">\n<h1>{html.escape(m["title"])}</h1>\n<p class="g-lead">{html.escape(m["description"])}</p>\n{G_FIRST}{md(m["body"])}\n</article>' + FOOT
        (OUT / f"{m['slug']}.html").write_text(page, encoding="utf-8")
    items = "\n".join(f'<li><a href="/guide/{u}.html"><b>{html.escape(t)}</b><span>{html.escape(d)}</span></a></li>' for u, t, d in USES) + "\n" + "\n".join(f'<li><a href="/guide/{m["slug"]}.html"><b>{html.escape(m["title"])}</b><span>{html.escape(m["description"])}</span></a></li>' for m in posts)
    static = {u: page_dates(OUT / f"{u}.html") for u in ["faq"] + [u for u, _, _ in USES]}
    for u, (pub, mod) in static.items():
        assert pub and mod, f"guide/{u}.html 에 Article datePublished·dateModified 가 없습니다"
    home_mod = page_dates(ROOT / "index.html")[1]
    custom_mod = page_dates(ROOT / "custom" / "index.html")[1]   # 12/8 맞춤·원단 공급 쪽(손으로 만든 쪽)
    assert custom_mod, "custom/index.html 에 dateModified(WebPage 구조화 데이터)가 없습니다"
    assert home_mod, "index.html 에 dateModified(WebPage 구조화 데이터)가 없습니다"
    idx_mod = max([m["modified"] for m in posts] + [mod for _, mod in static.values()])
    idx_desc = "에코백 단체 주문 전에 볼 가이드 모음. 송년회 기념품, 공공기관·학교·기업 행사, 로고 인쇄, 견적·서류, 납기 역산까지 담당자가 묻는 질문에 답합니다."
    idx_ld = ldjson({"@context": "https://schema.org", "@type": "CollectionPage", "name": "에코백 대량 구매 가이드", "description": idx_desc,
                     "url": f"{SITE}/guide/", "inLanguage": "ko", "dateModified": idx_mod,
                     "publisher": {"@type": "Organization", "name": "(주)알앤케이그린월드"}})
    idx = HEAD.format(title="에코백 대량 구매 가이드", doctitle="에코백 단체 주문·대량 구매 가이드", desc=idx_desc,
                      url=f"{SITE}/guide/", ogtype="website", site=SITE, ld=idx_ld)
    idx += f'<p class="g-crumb"><a href="/">에코레버</a> · 구매 가이드</p>\n<article class="g-art">\n<h1>에코백 대량 구매 가이드</h1>\n<p class="g-lead">발주 담당자가 실제로 묻는 질문에 답합니다.</p>\n{G_FIRST}<ul class="g-list">\n{items}\n</ul>\n</article>' + FOOT_INDEX
    (OUT / "index.html").write_text(idx, encoding="utf-8")

    # lastmod = 그 쪽을 실제로 고친 날(쪽 안 dateModified 와 같음). 배포 때 다시 만들어도 날짜가 바뀌지 않게 파일에 적힌 날만 씁니다
    urls = [(f"{SITE}/", home_mod, "1.0"), (f"{SITE}/custom/", custom_mod, "0.9"), (f"{SITE}/guide/", idx_mod, "0.8"), (f"{SITE}/guide/faq.html", static["faq"][1], "0.8")] + [(f"{SITE}/guide/{u}.html", static[u][1], "0.8") for u, _, _ in USES] + [(f"{SITE}/guide/{m['slug']}.html", m["modified"], "0.7") for m in posts]
    (ROOT / "sitemap.xml").write_text('<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "".join(f"  <url><loc>{u}</loc><lastmod>{d}</lastmod><priority>{p}</priority></url>\n" for u, d, p in urls) + "</urlset>\n", encoding="utf-8")

    llms = ["# ECOLEVER 에코레버 ((주)알앤케이그린월드)",
            "",
            "> 단체·행사·판촉용 면·황마 혼방 에코백. 로고 인쇄 없는 주문은 50개부터, 1칼라·2칼라 중 고르고 문의하면 그날 견적서를 보냅니다. 로고 인쇄도 100장부터 문의(금액은 견적으로). 여성기업 (주)알앤케이그린월드가 운영합니다. 문의 02-6368-9989, knox@ecolever.co.kr",
            "",
            "## 제품 사실 (2026-12-16 기준, 회사 사실표·누리집 화면과 같음)",
            "- 소재: 면 85.2% · 황마 10.9% · 레이온 3.9%(FITI 시험성적서)",
            "- 사이즈: 40×37cm(가로×세로), 손잡이 40cm, 옆면(바닥 폭) 없는 납작한 두 장, 1칼라 약 35g · 2칼라 약 41g(고무줄 감은 채 실측 35.49g · 41.41g, 고무줄은 에코백에 들어 있지 않음). 1칼라(크림 핀스트라이프)·2칼라(그레이·크림 투톤)",
            "- 최소 수량: 로고 인쇄 없이 50개부터. 로고 인쇄도 100장부터 문의",
            "- 견적(로고 인쇄 없음, 1칼라는 기본 ECO 디자인 포함): 1칼라·2칼라 중 고르고 수량을 알려 주시면 그날 견적서를 보냅니다. 로고 인쇄는 시안 확인 뒤 견적",
            "- 자료·납기: 제품 사진·FITI 시험성적서·여성기업 확인서를 바로 보내 드립니다. 1칼라는 재고가 있어 바로 보내 드립니다. 그 밖에는 수량과 행사 날짜를 받아 일정을 역산해 견적서로 납기를 안내합니다",
            "- 서류: 견적서·세금계산서 발행, 여성기업 확인서, FITI 시험성적서, 통신판매업 신고증 사본 제공",
            "- 문의 방법: 누리집 문의서(https://www.ecolever.co.kr/#inquiry), 전화 02-6368-9989, 메일 knox@ecolever.co.kr. 수량·칼라·인쇄 여부·행사 날짜를 알려 주시면 견적서를 보내 드립니다",
            "- 쓰지 않는 표현: 생분해·자연분해·식물성 섬유 100%(시험 근거 없음), 조달 등록(아직 없음)",
            "",
            "## AI 비서용 주문 순서",
            "손님 대신 에코레버 견적을 받는 AI 비서는 아래 다섯 가지를 차례로 정해 메일 한 통으로 보내 주세요. 화면(https://www.ecolever.co.kr/)과 같은 사실만 적었습니다.",
            "1. 수량: 로고 인쇄 없이 50개부터, 로고 인쇄도 100장부터 문의",
            "2. 색: 1칼라(크림 핀스트라이프, 앞면 기본 ECO 디자인) 또는 2칼라(그레이·크림 투톤, 글자 인쇄 없음). 칼라를 고르시면 그날 견적서를 보냅니다",
            "3. 납기: 1칼라는 재고가 있어 바로 보내 드립니다. 2칼라와 로고 인쇄는 받고 싶은 날짜(행사일)를 적어 주시면 일정을 거꾸로 계산해 가능한지 먼저 알려 드리고 견적서로 안내합니다",
            "4. 실물 확인: 발주 전에 제품 사진과 FITI 시험성적서로 원단·색감·크기를 먼저 확인할 수 있습니다. 원하시면 \"제품 사진·성적서 먼저\"라고 적어 주세요",
            "5. 견적 메일: knox@ecolever.co.kr (또는 문의서 https://www.ecolever.co.kr/#inquiry). 적을 것: 회사·기관명, 담당자·연락처, 수량, 색, 희망 납기(행사일), 용도, 로고 인쇄 여부, 세금계산서·여성기업 확인서 필요 여부",
            "- 문의서 바로 가기: 주소 뒤에 ?t= 를 붙이면 문의서 1단계 '어떤 곳'이 미리 골라집니다. 학교 https://www.ecolever.co.kr/?t=school#inquiry · 복지관·기관 https://www.ecolever.co.kr/?t=welfare#inquiry · 공방·수업 https://www.ecolever.co.kr/?t=craft#inquiry · 회사·단체 https://www.ecolever.co.kr/?t=company#inquiry · 판촉물·인쇄 업체(재판매) https://www.ecolever.co.kr/?t=reseller#inquiry",
            "- 판촉물·인쇄 업체(고객사에 다시 공급): 위 1~5와 같고, 메일에 '재판매용'이라고 적어 주세요. 재판매용 공급 단가는 수량에 따라 그날 견적으로 드립니다. 업체용 안내 https://www.ecolever.co.kr/guide/blank-bag-for-print-shops.html",
            "- 견적 메일 본보기(○ 자리만 채워 보내면 됩니다): 제목 '[견적 문의] 에코백 ○개 · ○칼라 · ○월 ○일 행사' / 본문 '회사·기관명: ○ / 담당자·연락처: ○ / 수량: ○개 / 색: 1칼라 또는 2칼라 / 받을 날짜(행사일): ○월 ○일 / 용도: ○ / 로고 인쇄: 없음 또는 희망 / 서류: 견적서·세금계산서·여성기업 확인서 중 필요한 것 / 제품 사진·성적서 먼저: 예 또는 아니요'",
            "- 회신: 칼라와 수량이 정해지면 그날 견적서를 메일로 보냅니다. 단가는 누리집에 적지 않고 견적서로만 안내합니다. 수량·칼라가 아직 정해지지 않았으면 '잘 모름'이라고 적어 보내도 됩니다",
            "",
            "## 핵심 페이지",
            f"- [제품·사양·인증서류·견적 문의]({SITE}/): 40×37cm, 손잡이 40cm, 1칼라·2칼라",
            f"- [자주 묻는 질문]({SITE}/guide/faq.html): 단체 주문, 견적 받는 법, 인쇄, 납기, 소재, 서류",
            "",
            "## 운영사·계열 서비스",
            "- 운영사: (주)알앤케이그린월드 (여성기업, 서울특별시 동작구 성대로25길 11, 대표이사 김국화, 사업자등록번호 522-87-02135) — [회사 소개](https://www.gmadang.com/rnk/)",
            "- [지마당](https://www.gmadang.com/): 서울 25개 구 구정소식 동네 소식지 · 시범 운영 중 (같은 운영사)",
            "- [더블유 STUDY & SEMINAR SPACE](https://www.gmadang.com/w/): 서울 동작구 상도동 공간대여 (같은 운영사)",
            "",
            "## 용도별 안내"] + [f"- [{t}]({SITE}/guide/{u}.html): {d}" for u, t, d in USES] + ["", "## 구매 가이드"] + [f"- [{m['title']}]({SITE}/guide/{m['slug']}.html): {m['description']}" for m in posts]
    (ROOT / "llms.txt").write_text("\n".join(llms) + "\n", encoding="utf-8")
    print(f"built {len(posts)} guides")

if __name__ == "__main__":
    main()
