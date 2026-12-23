const $ = s => document.querySelector(s);
const root = document.documentElement;
const esc = s => String(s).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));

// Light / dark
function setTheme(t) {
  root.dataset.theme = t;
  $('#theme').setAttribute('aria-label', t === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
}
let saved; try { saved = localStorage.getItem('theme'); } catch {}
setTheme(saved || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
$('#theme').onclick = () => {
  setTheme(root.dataset.theme === 'dark' ? 'light' : 'dark');
  try { localStorage.setItem('theme', root.dataset.theme); } catch {}
};
$('#year').textContent = new Date().getFullYear();

// Find posts: on github.io, read the posts folder; elsewhere, use posts/posts.json
async function listFiles() {
  if (location.hostname.endsWith('.github.io')) {
    const user = location.hostname.split('.')[0];
    const seg = location.pathname.split('/')[1];
    const repo = seg && !seg.endsWith('.html') ? seg : location.hostname;
    const res = await fetch(`https://api.github.com/repos/${user}/${repo}/contents/posts`);
    if (res.ok) return (await res.json()).map(f => f.name).filter(n => n.endsWith('.md'));
  }
  return (await fetch('posts/posts.json')).json();
}

// Read the "--- title / date / summary ---" block at the top of a post
async function loadPost(file) {
  const res = await fetch('posts/' + file);
  if (!res.ok) throw new Error('Post not found');
  let body = (await res.text()).replace(/\r/g, '');
  const meta = { slug: file.slice(0, -3), title: file.slice(0, -3), date: '', summary: '', author: 'Your Name' };
  const head = body.match(/^---\n([\s\S]*?)\n---\n/);
  if (head) {
    head[1].split('\n').forEach(line => {
      const i = line.indexOf(':');
      if (i > 0) meta[line.slice(0, i).trim()] = line.slice(i + 1).trim();
    });
    body = body.slice(head[0].length);
  }
  return { meta, body };
}

// Markdown + LaTeX math + citations
function render(src) {
  const code = [], math = [], refs = {}, order = [];
  src = src.replace(/(```[\s\S]*?```|`[^`\n]*`|\\\$)|(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\$(?!\s)(?:\\.|[^$\\\n])+?\$)/g,
    (m, c, t) => c ? `@@C${code.push(c) - 1}@@` : `@@M${math.push(t) - 1}@@`);
  src = src.replace(/^\[@([\w-]+)\]:\s*(.+)$/gm, (m, key, text) => (refs[key] = text, ''));
  src = src.replace(/\[(@[\w-]+(?:;\s*@[\w-]+)*)\]/g, (m, group) => '[' + group.split(';').map(k => {
    const key = k.trim().slice(1);
    if (!refs[key]) return '?';
    if (!order.includes(key)) order.push(key);
    return `<button class="cite" data-ref="${key}">${order.indexOf(key) + 1}</button>`;
  }).join(', ') + ']');
  src = src.replace(/^@pdf\s+(\S+)$/gm, (m, url) => `<iframe src="${url}" title="PDF"></iframe>\n\n<a href="${url}">Download PDF</a>`);
  src = src.replace(/@@C(\d+)@@/g, (m, i) => code[i]);
  let html = marked.parse(src);
  html = html.replace(/@@M(\d+)@@/g, (m, i) => {
    const t = math[i];
    const display = t.startsWith('$$') || t.startsWith('\\[');
    const n = t.startsWith('$') && !display ? 1 : 2;
    return katex.renderToString(t.slice(n, -n), { displayMode: display, throwOnError: false });
  });
  if (order.length) {
    html += '<h2>References</h2><ol class="refs">' +
      order.map(k => `<li id="ref-${k}">${marked.parseInline(refs[k])}</li>`).join('') + '</ol>';
  }
  return html;
}

async function showList() {
  try {
    const posts = await Promise.all((await listFiles()).map(async f => (await loadPost(f)).meta));
    posts.sort((a, b) => b.date.localeCompare(a.date));
    $('#posts').innerHTML = posts.slice(0, $('#post') ? 3 : posts.length).map(p => `<li>${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : '<span></span>'}<div><time>${esc(p.date)}</time>
      <h3><a href="./?p=${encodeURIComponent(p.slug)}">${esc(p.title)}</a></h3><p>${esc(p.summary)}</p></div></li>`).join('')
      || '<li>No posts yet. Add a .md file to the posts folder.</li>';
  } catch {
    $('#posts').innerHTML = '<li>Posts could not be loaded. Refresh the page in a few minutes.</li>';
  }
}

// Update a tag in <head>, creating the canonical link if needed
function setMeta(selector, attr, value) {
  let el = $(selector);
  if (!el) {
    el = document.head.appendChild(document.createElement('link'));
    el.rel = 'canonical';
  }
  el.setAttribute(attr, value);
}

async function route() {
  const old = location.hash.startsWith('#post/') && location.hash.slice(6);
  if (old) return location.replace('./?p=' + old);
  const slug = new URLSearchParams(location.search).get('p');
  const isPost = !!slug;
  setMeta('link[rel=canonical]', 'href', location.origin + location.pathname.replace('index.html', '') + (isPost ? '?p=' + encodeURIComponent(slug) : ''));
  $('#home').hidden = isPost;
  $('#post').hidden = !isPost;
  if (!isPost) {
    document.title = 'Your Name | AI Researcher';
    document.getElementById(location.hash.slice(1))?.scrollIntoView();
    return;
  }
  const el = $('#post');
  el.innerHTML = 'Loading…';
  scrollTo(0, 0);
  try {
    const { meta, body } = await loadPost(slug + '.md');
    document.title = meta.title + ' | ' + meta.author;
    setMeta('meta[name=description]', 'content', meta.summary);
    setMeta('meta[property="og:title"]', 'content', meta.title);
    setMeta('meta[property="og:description"]', 'content', meta.summary);
    const bib = `@misc{${meta.slug},\n  author = {${meta.author}},\n  title = {${meta.title}},\n  year = {${meta.date.slice(0, 4)}},\n  url = {${location.href}}\n}`;
    el.innerHTML = `<a href="./#writing">Back to writing</a><h1>${esc(meta.title)}</h1>
      <p class="meta">${esc(meta.author)}, ${esc(meta.date)}</p>${render(body)}
      <div class="tools"><button id="share">Share</button>
      <a target="_blank" rel="noopener" href="https://twitter.com/intent/tweet?url=${encodeURIComponent(location.href)}&text=${encodeURIComponent(meta.title)}">X</a>
      <a target="_blank" rel="noopener" href="https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(location.href)}">LinkedIn</a>
      <a href="mailto:?subject=${encodeURIComponent(meta.title)}&body=${encodeURIComponent(location.href)}">Email</a>
      <button id="copy">Copy BibTeX</button><button onclick="print()">Save as PDF</button></div>
      <pre>${esc(bib)}</pre>`;
    $('#share').onclick = async e => {
      try {
        if (navigator.share) await navigator.share({ title: meta.title, url: location.href });
        else { await navigator.clipboard.writeText(location.href); e.target.textContent = 'Link copied'; }
      } catch {} // the reader closed the share sheet
    };
    $('#copy').onclick = e => navigator.clipboard.writeText(bib).then(() => e.target.textContent = 'Copied');
    el.querySelectorAll('[data-ref]').forEach(b => b.onclick = () =>
      document.getElementById('ref-' + b.dataset.ref).scrollIntoView({ block: 'center' }));
  } catch {
    el.innerHTML = '<p>Post not found. <a href="./#writing">Back to writing</a></p>';
  }
}
// more.html shows only the section named in the address
function showDetail() {
  const id = location.hash.slice(1);
  const found = document.getElementById(id);
  document.querySelectorAll('#details section').forEach(s => s.hidden = !!found && s.id !== id);
  scrollTo(0, 0);
}
if ($('#post')) {
  addEventListener('hashchange', route);
  showList().then(route);
} else {
  addEventListener('hashchange', showDetail);
  showList();
  showDetail();
}

// Mobile menu
function setMenu(open) {
  $('nav').classList.toggle('open', open);
  $('#burger').setAttribute('aria-expanded', open);
}
$('#burger').onclick = () => setMenu(!$('nav').classList.contains('open'));
$('#menu').onclick = e => { if (e.target.closest('a')) setMenu(false); };
addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });
// Close the menu when tapping outside it
addEventListener('click', e => { if (!e.target.closest('nav')) setMenu(false); });
