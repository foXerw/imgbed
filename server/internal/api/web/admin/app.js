import { paths } from './icons.js'
import { demo, selfHosted, github, ensure } from './providers.js'
const $ = (id) => document.getElementById(id)
const server = document.documentElement.dataset.mode === 'server'
const el = (tag, cls = '', text = '') => {
  const node = document.createElement(tag)
  node.className = cls
  node.textContent = text
  return node
}
const block = (cls, ...children) => {
  const n = el('div', cls)
  n.append(...children)
  return n
}
const icon = (name) => {
  const wrap = el('span')
  // Only bundled, static Lucide paths are parsed as markup.
  wrap.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' +
    paths[name] +
    '</svg>'
  return wrap.firstChild
}
for (const node of document.querySelectorAll('[data-i]')) node.prepend(icon(node.dataset.i))
const mark = (node, name, label) => {
  node.replaceChildren()
  if (name) node.append(icon(name))
  if (label) node.append(label)
  return node
}
function btn(name, label, fn, cls = 'secondary') {
  const n = mark(el('button', cls), name, label)
  n.type = 'button'
  n.onclick = fn
  return n
}
function ib(name, title, fn, cls = '') {
  const n = btn(name, '', fn, 'icon ' + cls)
  n.title = title
  n.setAttribute('aria-label', title)
  return n
}
function link(text, url, cls = '') {
  const n = el('a', cls, text)
  n.href = url
  n.rel = 'noopener noreferrer'
  n.target = '_blank'
  n.append(icon('arrow-up-right'))
  return n
}
const bytes = (n) =>
  n < 1024
    ? n + ' B'
    : n < 1048576
      ? Math.round(n / 1024) + ' KB'
      : n < 1073741824
        ? (n / 1048576).toFixed(1) + ' MB'
        : (n / 1073741824).toFixed(2) + ' GB'
const stamp = (n) => (n ? new Date(n).toLocaleDateString('zh-CN') : '日期未知')
const sizeOf = (items) => bytes(items.reduce((n, x) => n + x.size, 0))
const pages = {
  overview: '工作台',
  all: '全部图片',
  favorites: '我的收藏',
  free: '未发现引用',
  trash: '回收站',
  refs: 'OnePost 引用',
  settings: '存储与设置',
}
const modal = $('modal'),
  content = $('content'),
  slot = $('dialogContent')
let provider,
  view,
  items = [],
  page = 'all',
  album = '',
  type = '全部',
  query = '',
  display = 'grid',
  current = 1,
  filters = {},
  busy = false,
  timer
let selected = new Set(),
  visible = []
const perPage = 24
const message = (text) => {
  if (modal.open) {
    $('dialogError').textContent = text
    return
  }
  clearTimeout(timer)
  $('toast').textContent = text
  $('toast').hidden = false
  timer = setTimeout(() => ($('toast').hidden = true), 3400)
}
async function run(fn) {
  if (busy) return
  busy = true
  document.body.setAttribute('aria-busy', 'true')
  $('dialogError').textContent = ''
  $('loginError').textContent = ''
  $('shell').inert = true
  $('gate').inert = true
  slot.inert = true
  try {
    await fn()
  } catch (e) {
    const msg = e.message || '操作未完成'
    if (!$('gate').hidden && !modal.open) $('loginError').textContent = msg
    else message(msg)
  } finally {
    busy = false
    document.body.removeAttribute('aria-busy')
    $('shell').inert = false
    $('gate').inert = false
    slot.inert = false
  }
}
const close = () => {
  if (!busy) modal.close()
}
$('close').onclick = close
modal.oncancel = (e) => {
  if (busy) e.preventDefault()
}
modal.onclose = () => {
  if (!modal.open) {
    slot.replaceChildren()
    $('dialogError').textContent = ''
  }
}
function show(title, children, kind = '') {
  modal.className = kind
  $('dialogTitle').textContent = title
  slot.replaceChildren(...children)
  $('dialogError').textContent = ''
  if (!modal.open) modal.showModal()
  modal.scrollTop = 0
}
const note = (text, warn = false) => el('div', warn ? 'note attention' : 'note', text)
const field = (label, value) => block('field', el('span', '', label), el('strong', '', value))
function input(label, name, init = '', placeholder = '', type = 'text') {
  const l = el('label', '', label),
    n = el('input')
  n.name = name
  n.type = type
  n.value = init
  n.placeholder = placeholder
  n.autocomplete = type === 'password' ? 'new-password' : 'off'
  n.maxLength = type === 'password' ? 512 : 250
  l.append(n)
  return l
}
function form(title, children, submit, fn, danger = false) {
  const f = el('form'),
    go = btn('', submit, null, 'primary' + (danger ? ' danger' : ''))
  go.type = 'submit'
  f.append(...children, block('form-end', btn('', '取消', close), go))
  f.onsubmit = (e) => {
    e.preventDefault()
    const data = Object.fromEntries(new FormData(f))
    run(() => fn(data))
  }
  show(title, [f])
  return f
}
function connect() {
  const f = form(
    '连接 GitHub 图床',
    [
      note(
        '使用个人公开仓库。图片、相册名称、标签和公开文章的引用记录会写到仓库，任何人均可查看。',
        true,
      ),
      input('图片仓库', 'repo', view?.config.repo || '', '用户名/blog-images'),
      input('图片目录', 'dir', view?.config.dir || 'images', '与 OnePost 保持一致'),
      input('CDN 访问前缀 · 可选', 'cdn', view?.config.cdn || '', '默认使用 GitHub Raw'),
      input('细粒度访问令牌', 'token', '', 'github_pat_…', 'password'),
      el(
        'small',
        '',
        '仅授权这个仓库的 Contents 读写权限。令牌只发送给 api.github.com，刷新后需要重新连接。',
      ),
      block(
        'split',
        link('新建仓库', 'https://github.com/new?name=blog-images', 'inline'),
        link('创建令牌', 'https://github.com/settings/personal-access-tokens/new', 'inline'),
      ),
    ],
    '连接图库',
    async (options) => {
      options.token = window.SuiteAuth?.selected(f) || options.token
      f.elements.token.value = ''
      await start(github(options))
    },
  )
  for (const name of ['token', 'dir', 'repo']) f.elements[name].required = true
  window.SuiteAuth?.mount(f, f.elements.token, 'imgbed')
}
function logout() {
  provider?.close?.()
  provider = view = undefined
  items = []
  selected.clear()
  slot.replaceChildren()
  content.replaceChildren()
  $('adminToken').value = ''
  location.reload()
}
$('login').onsubmit = (e) => {
  e.preventDefault()
  const token = $('adminToken').value.trim()
  $('adminToken').value = ''
  run(() => start(selfHosted(token)))
}
function menu(open = false) {
  $('sidebar').classList.toggle('open', open)
  $('shade').hidden = !open
}
$('menu').onclick = () => menu(true)
$('shade').onclick = $('closeNav').onclick = () => menu()
$('connect').onclick = $('workspace').onclick = () => {
  menu()
  provider.mode === 'demo' ? connect() : go('settings')
}
$('settings').onclick = $('storage').onclick = () => go('settings')
$('reload').onclick = () =>
  run(async () => {
    await reload()
    message('图库已刷新')
  })
async function start(adapter) {
  const data = await adapter.load()
  provider?.close?.()
  provider = adapter
  view = data
  modal.close()
  $('shell').hidden = false
  $('gate').hidden = true
  go('all')
}
async function reload() {
  view = await provider.load()
  selected.clear()
  render()
}
function go(next, name = '') {
  menu()
  page = next
  album = name
  current = 1
  type = '全部'
  filters = {}
  query = ''
  $('search').value = ''
  selected.clear()
  render()
  window.scrollTo(0, 0)
}
const active = () => items.filter((i) => !i.trashedAt)
const unique = (list) =>
  [...new Set(list.filter(Boolean))].sort((a, b) => a.localeCompare(b, 'zh-CN'))
const albums = () => unique(active().map((i) => i.album))
function buildItems() {
  const used = new Map()
  for (const ref of Object.values(view.catalog.sources)) {
    for (const id of new Set(ref.images)) {
      if (!used.has(id)) used.set(id, [])
      used.get(id).push(ref)
    }
  }
  items = (view.files || []).map((f) => {
    const m = view.catalog.images[f.id] || {}
    return {
      ...f,
      name: String(m.name || f.id.split('/').pop()),
      album: String(m.album || ''),
      tags: Array.isArray(m.tags) ? m.tags.map(String) : [],
      favorite: !!m.favorite,
      trashedAt: m.trashedAt,
      ext: f.id.split('.').pop().toUpperCase().replace('JPEG', 'JPG'),
      refs: used.get(f.id) || [],
    }
  })
}
function nav() {
  const isDemo = provider.mode === 'demo',
    gh = provider.mode === 'github'
  $('workspace').replaceChildren(
    block('symbol', icon(gh ? 'github' : isDemo ? 'layers' : 'server')),
    block(
      'text',
      el('strong', '', provider.name),
      el('small', '', gh ? 'GitHub 轻量模式' : isDemo ? '仅本次会话' : '自托管模式'),
    ),
    icon('chevrons-up-down'),
  )
  mark(
    $('connect'),
    isDemo ? 'github' : gh ? 'github' : 'server',
    isDemo ? '连接 GitHub' : gh ? 'GitHub 图库' : '自托管',
  )
  const n = $('nav')
  n.replaceChildren(el('div', 'nav-label', '工作空间'))
  function entry(id, ic, count, name) {
    const on = name ? album === name : page === id && !album
    const b = btn(
      ic,
      '',
      () => go(id, name),
      'nav-item' + (on ? ' active' : '') + (name ? ' album-link' : ''),
    )
    if (on) b.setAttribute('aria-current', 'page')
    b.append(el('span', '', name || pages[id]))
    if (count !== undefined) b.append(el('small', '', count))
    n.append(b)
  }
  const live = active()
  entry('overview', 'layout-dashboard')
  entry('all', 'images', live.length)
  entry('favorites', 'heart', live.filter((f) => f.favorite).length)
  entry('free', 'unlink', live.filter((f) => !f.refs.length).length)
  entry('trash', 'trash-2', items.length - live.length)
  const label = el('div', 'nav-label', '相册')
  label.append(ib('plus', '新建相册', () => newAlbum()))
  n.append(label)
  for (const name of albums())
    entry('all', 'folder', live.filter((f) => f.album === name).length, name)
  if (!albums().length) n.append(btn('folder-plus', '整理到相册', () => newAlbum(), 'nav-item'))
  n.append(el('div', 'nav-label', '应用集成'))
  entry('refs', 'link-2', Object.keys(view.catalog.sources).length)
  $('settings').classList.toggle('active', page === 'settings')
  $('storage').replaceChildren(
    block('inline', icon('hard-drive'), el('span', '', '已用存储')),
    block('split', el('strong', '', sizeOf(items)), el('small', '', items.length + ' 个文件')),
  )
}
function find(f) {
  return (
    !query ||
    [f.name, f.id, f.album, ...f.tags, ...f.refs.map((s) => s.title)]
      .join(' ')
      .toLowerCase()
      .includes(query)
  )
}
function filtered() {
  const rows = items.filter((f) => {
    if ((page === 'trash') !== !!f.trashedAt || (album && f.album !== album)) return false
    if ((page === 'favorites' && !f.favorite) || (page === 'free' && f.refs.length)) return false
    if (
      type !== '全部' &&
      (type === '其他' ? ['PNG', 'JPG', 'WEBP'].includes(f.ext) : f.ext !== type)
    )
      return false
    return (
      (!filters.album || f.album === filters.album) &&
      (!filters.tag || f.tags.includes(filters.tag)) &&
      (!filters.linked || (filters.linked === '有引用') === !!f.refs.length) &&
      find(f)
    )
  })
  const order = $('sort').value
  return rows.sort((a, b) => {
    if (order === 'name') return a.name.localeCompare(b.name, 'zh-CN')
    if (order === 'size') return b.size - a.size
    if (order === 'refs') return b.refs.length - a.refs.length
    const diff = (Date.parse(a.uploadedAt) || 0) - (Date.parse(b.uploadedAt) || 0)
    return order === 'time' ? -diff : diff
  })
}
function render() {
  buildItems()
  nav()
  const gallery = ['all', 'favorites', 'free', 'trash'].includes(page)
  const live = active(),
    rows = filtered()
  $('title').textContent = album || pages[page]
  $('where').textContent = album ? '相册' : gallery ? '媒体库' : pages[page]
  $('subtitle').textContent =
    {
      overview: '图库用量、上传趋势与文章引用',
      settings: '当前连接和应用权限',
      refs: '按发布目标查看已登记的文章和图片',
      trash: '外链仍可访问，移入回收站不会删除原文件。',
      free: '仅统计已登记的 OnePost 引用，其他网站仍可能使用这些图片。',
    }[page] ||
    '共 ' +
      rows.length +
      ' 张图片 · ' +
      sizeOf(rows) +
      (provider.mode === 'demo' ? ' · 示例仅本页有效' : '')
  $('filterbar').hidden = !gallery
  $('albumAction').hidden = !gallery || page === 'trash'
  $('upload').hidden = ['settings', 'trash', 'refs'].includes(page)
  $('search').disabled = page === 'settings'
  $('activeFilters').replaceChildren()
  $('pagination').replaceChildren()
  content.replaceChildren()
  if (gallery) {
    $('types').replaceChildren(
      ...['全部', 'JPG', 'PNG', 'WEBP', '其他'].map((t) =>
        btn(
          '',
          t,
          () => {
            type = t
            resetPage()
          },
          type === t ? 'active' : '',
        ),
      ),
    )
    for (const key of Object.keys(filters))
      if (filters[key])
        $('activeFilters').append(
          btn(
            'x',
            filters[key],
            () => {
              delete filters[key]
              resetPage()
            },
            'chip',
          ),
        )
    for (const v of ['grid', 'list']) {
      $(v).classList.toggle('active', display === v)
      $(v).setAttribute('aria-pressed', String(display === v))
    }
    current = Math.max(1, Math.min(current, Math.ceil(rows.length / perPage)))
    visible = rows.slice((current - 1) * perPage, current * perPage)
    if (!visible.length)
      empty(
        content,
        '没有符合条件的图片',
        !items.length ? '点击上传图片，或将文件拖到这里。' : '可以切换相册或调整筛选条件。',
      )
    else content.append(block(display, ...visible.map(card)))
    if (rows.length > perPage) {
      const turn = (step) => {
        current += step
        render()
        window.scrollTo(0, 0)
      }
      const prev = ib('chevron-left', '上一页', () => turn(-1)),
        next = ib('chevron-right', '下一页', () => turn(1))
      prev.disabled = current === 1
      next.disabled = current * perPage >= rows.length
      $('pagination').append(
        prev,
        el('span', '', current + ' / ' + Math.ceil(rows.length / perPage)),
        next,
      )
    }
  } else if (page === 'overview') overview(live)
  else if (page === 'refs') references()
  else settings()
  selection()
}
function resetPage() {
  current = 1
  selected.clear()
  render()
}
function empty(parent, title, subtitle) {
  parent.append(block('empty', icon('images'), el('h2', '', title), el('p', '', subtitle)))
}
function photo(f, cls = '') {
  const img = el('img', cls)
  img.alt = f.name
  img.loading = 'lazy'
  img.referrerPolicy = 'no-referrer'
  img.src = f.src || f.url
  return img
}
function usage(f) {
  const used = f.refs.length
  return btn(
    used ? 'link-2' : '',
    used ? used + ' 引用' : '无记录',
    () => detail(f),
    'usage' + (used ? '' : ' free'),
  )
}
function favorite(f) {
  return ib(
    'heart',
    f.favorite ? '取消收藏' : '收藏',
    () => run(() => edit({ action: 'edit', ids: [f.id], favorite: !f.favorite })),
    'fav' + (f.favorite ? ' on' : ''),
  )
}
function pick(f) {
  if (!selected.has(f.id) && selected.size >= 200) {
    message('单次最多选择 200 张图片')
    return
  }
  selected.has(f.id) ? selected.delete(f.id) : selected.add(f.id)
  selection()
}
function card(f) {
  const open = () => (selected.size ? pick(f) : detail(f))
  const name = btn('', f.name, open, 'filename')
  name.title = f.name
  const options = ib('ellipsis', '管理 ' + f.name, () => detail(f))
  const select = ib('square', '选择 ' + f.name, () => pick(f), 'pick')
  const preview = btn('', '', open, 'open-image')
  preview.append(photo(f))
  preview.setAttribute('aria-label', '查看 ' + f.name)
  let part
  if (display === 'list') {
    preview.className = 'tiny'
    part = block(
      'file-row',
      select,
      preview,
      name,
      el('small', '', bytes(f.size)),
      el('small', '', stamp(f.uploadedAt)),
      usage(f),
      favorite(f),
      options,
    )
  } else {
    const head = block('thumb', preview, select, favorite(f))
    const meta = block(
      'file-meta',
      el('span', '', f.ext),
      el('span', 'size', '·  ' + bytes(f.size)),
      usage(f),
    )
    part = block('card', head, block('file-body', block('row', name, options), meta))
  }
  part.dataset.id = f.id
  return part
}
function selection() {
  const bar = $('selection')
  bar.hidden = !selected.size
  const all = visible.length > 0 && visible.every((i) => selected.has(i.id))
  mark($('chooseAll'), all ? 'square-check' : 'square')
  $('chooseAll').disabled = !visible.length
  $('chooseAll').setAttribute('aria-pressed', String(all))
  content.classList.toggle('selecting', !!selected.size)
  content.querySelectorAll('[data-id]').forEach((node) => {
    const on = selected.has(node.dataset.id)
    node.classList.toggle('selected', on)
    const pick = node.querySelector('.pick')
    pick.classList.toggle('on', on)
    pick.setAttribute('aria-pressed', String(on))
    mark(pick, on ? 'check' : 'square')
  })
  if (!selected.size) return
  const ids = [...selected],
    trash = page === 'trash'
  const copyAll = async () => {
    const lines = items.filter((i) => selected.has(i.id)).map((i) => i.url)
    try {
      await navigator.clipboard.writeText(lines.join('\n'))
      message('已复制 ' + lines.length + ' 条链接')
    } catch {
      const area = el('textarea')
      area.value = lines.join('\n')
      area.rows = 7
      area.readOnly = true
      show('复制链接', [area])
      area.select()
    }
  }
  bar.replaceChildren(
    el('strong', '', '已选 ' + ids.length + ' 张'),
    ib('copy', '复制所选链接', copyAll),
    trash
      ? btn('archive-restore', '恢复', () => run(() => edit({ action: 'restore', ids }, '已恢复')))
      : btn('tags', '整理', () => organize(ids)),
    btn('trash-2', trash ? '永久删除' : '移入回收站', () => remove(ids, trash), 'warn'),
    ib('x', '取消选择', () => {
      selected.clear()
      selection()
    }),
  )
}
$('chooseAll').onclick = () => {
  const all = visible.every((f) => selected.has(f.id))
  for (const f of visible)
    if (all) selected.delete(f.id)
    else if (selected.size < 200) selected.add(f.id)
    else message('单次最多选择 200 张图片')
  selection()
}
for (const v of ['grid', 'list'])
  $(v).onclick = () => {
    display = v
    render()
  }
$('sort').onchange = () => resetPage()
$('search').oninput = (e) => {
  const word = e.target.value
  if (page === 'overview') {
    go('all')
    $('search').value = word
  }
  query = word.trim().toLowerCase()
  resetPage()
}
function choice(label, key, list, value) {
  const n = el('label', '', label),
    c = el('select')
  c.name = key
  for (const item of ['', ...list]) c.add(new Option(item || '不限', item))
  c.value = value || ''
  n.append(c)
  return n
}
$('filter').onclick = () =>
  form(
    '筛选图片',
    [
      choice('相册', 'album', albums(), filters.album),
      choice('标签', 'tag', unique(items.flatMap((i) => i.tags)), filters.tag),
      choice('引用状态', 'linked', ['有引用', '无记录'], filters.linked),
    ],
    '应用筛选',
    async (data) => {
      filters = data
      modal.close()
      resetPage()
    },
  )
async function edit(op, notice) {
  ensure(op.ids.length <= 200, '单次最多处理 200 张图片。')
  await provider.edit(op, view.catalog.revision)
  await reload()
  modal.close()
  if (notice) message(notice)
}
function remove(ids, purge) {
  const linked = items.filter((i) => ids.includes(i.id) && i.refs.length)
  if (linked.length) {
    show('图片正在被引用', [
      note(
        '所选图片中有 ' +
          linked.length +
          ' 张已被 OnePost 引用。请先修改文章并重新发布，或从托管库撤回。',
        true,
      ),
      ...linked.map((f) => block('box', el('h3', '', f.name), ...f.refs.map(sourceRow))),
    ])
    return
  }
  show(
    purge ? '永久删除 ' + ids.length + ' 张图片？' : '将 ' + ids.length + ' 张图片移入回收站？',
    [
      note('没有查到 OnePost 引用。手动外链和未登记的网站仍可能使用这些图片。', true),
      el(
        'p',
        '',
        purge
          ? provider.mode === 'github'
            ? '此操作从默认分支移除文件，历史提交和历史链接可能仍可访问。'
            : '此操作无法撤销，公开链接将失效。'
          : '可从回收站恢复，原有外链继续有效。',
      ),
      block(
        'form-end',
        btn('', '取消', close),
        btn(
          'trash-2',
          purge ? '确认永久删除' : '移入回收站',
          () =>
            run(() =>
              edit({ action: purge ? 'purge' : 'trash', ids }, purge ? '已删除' : '已移入回收站'),
            ),
          'primary danger',
        ),
      ),
    ],
  )
}
function organize(ids, newName) {
  const one = ids.length === 1 ? items.find((f) => f.id === ids[0]) : null
  const list = el('datalist')
  list.id = 'choices'
  albums().forEach((a) => list.append(new Option(a)))
  const albumField = input('相册', 'album', newName ?? one?.album ?? '', '新建或选择已有相册')
  albumField.querySelector('input').setAttribute('list', 'choices')
  const children = [
    albumField,
    list,
    input('标签 · 用逗号分隔', 'tags', one?.tags.join('，') || '', '如 旅行，封面'),
  ]
  if (one) children.unshift(input('显示名称 · 不改变原图链接', 'name', one.name))
  else children.push(note('所填字段会批量替换，空白字段保留原值。'))
  if (provider.mode === 'github') children.push(note('公开仓库中的名称、标签和相册对所有人可见。'))
  form('整理 ' + ids.length + ' 张图片', children, '保存修改', async (data) => {
    const op = { action: 'edit', ids }
    if (one) op.name = data.name.trim()
    if (one || data.album.trim()) op.album = data.album.trim()
    if (one || data.tags.trim()) op.tags = unique(data.tags.split(/[,，]/).map((v) => v.trim()))
    await edit(op, '已更新图库信息')
  })
}
function newAlbum() {
  menu()
  const ids = [...selected]
  if (ids.length) return organize(ids)
  const files = active().filter(find)
  if (!files.length) {
    message('先上传或选中图片，再建立相册。')
    return
  }
  const picks = el('div', 'album-picks')
  const chosen = new Set()
  for (const f of files.slice(0, 200)) {
    const b = btn(
      '',
      '',
      () => {
        chosen.has(f.id) ? chosen.delete(f.id) : chosen.add(f.id)
        b.classList.toggle('marked', chosen.has(f.id))
      },
      'tiny',
    )
    b.title = f.name
    b.append(photo(f))
    picks.append(b)
  }
  const f = form(
    '新建相册',
    [
      input('相册名称', 'album', '', '给相册取个名字'),
      el('small', '', '选择图片加入相册。每张图片属于一个相册，可添加多个标签。'),
      picks,
    ],
    '创建并加入',
    async (data) => {
      ensure(data.album.trim() && chosen.size, '请输入名称，并至少选择一张图片。')
      await edit({ action: 'edit', ids: [...chosen], album: data.album.trim() })
      go('all', data.album.trim())
    },
  )
  f.elements.album.required = true
}
$('albumAction').onclick = newAlbum
function sourceRow(s) {
  const linkOK = /^https:\/\/github\.com\//.test(s.link)
  return block(
    'ref-item',
    block(
      '',
      linkOK ? link(s.title, s.link) : el('strong', '', s.title || '私有发布目标'),
      el('small', '', stamp(s.updatedAt) + ' · ' + s.images.length + ' 张配图'),
    ),
  )
}
function detail(f) {
  const thumb = photo(f)
  const body = block('stack')
  const copy = (text, label) => async () => {
    try {
      await navigator.clipboard.writeText(text)
      $('dialogError').textContent = '已复制' + label
    } catch {
      $('dialogError').textContent = '复制受限，请从下方选择地址。'
    }
  }
  const url = el('input')
  url.readOnly = true
  url.value = f.url
  url.onfocus = () => url.select()
  const download = link('原图', f.src || f.url, 'btn')
  download.download = f.name
  const refList = block('stack', el('h3', '', 'OnePost 引用 · ' + f.refs.length))
  if (f.refs.length) refList.append(...f.refs.map(sourceRow))
  else refList.append(el('small', '', '未登记引用，站外手动链接不在统计范围内。'))
  const dimensions = field('分辨率', '读取中')
  thumb.onload = () =>
    (dimensions.lastChild.textContent = thumb.naturalWidth + ' × ' + thumb.naturalHeight)
  thumb.onerror = () => (dimensions.lastChild.textContent = '无法读取')
  body.append(
    block(
      'copybar',
      btn('copy', '复制链接', copy(f.url, '链接')),
      btn(
        'code-xml',
        'Markdown',
        copy('![' + f.name.replace(/[\[\]\\]/g, '') + '](' + f.url + ')', 'Markdown'),
      ),
      download,
    ),
    url,
    field('文件大小', bytes(f.size)),
    dimensions,
    field('上传日期', stamp(f.uploadedAt)),
    field('相册', f.album || '未归档'),
    field('标签', f.tags.join(' · ') || '未添加'),
    refList,
    block(
      'split',
      f.trashedAt
        ? btn('archive-restore', '恢复图片', () =>
            run(() => edit({ action: 'restore', ids: [f.id] }, '已恢复')),
          )
        : btn('pencil', '整理图片', () => organize([f.id])),
      btn(
        'trash-2',
        f.trashedAt ? '永久删除' : '移入回收站',
        () => remove([f.id], !!f.trashedAt),
        'secondary warn',
      ),
    ),
  )
  show(f.name, [block('details', block('lightbox', thumb), body)], 'detail')
}
function strip(files) {
  return block(
    'strip',
    ...files.map((f) => {
      const b = btn('', '', () => detail(f), 'tiny')
      b.title = f.name
      b.append(photo(f))
      return b
    }),
  )
}
function overview(live) {
  const stat = (name, label, value) =>
    block('metric', block('inline', icon(name), label), el('strong', '', value))
  const linked = items.filter((f) => f.refs.length)
  content.append(
    block(
      'metrics',
      stat('images', '在库图片', live.length),
      stat('hard-drive', '已用空间', sizeOf(items)),
      stat('link-2', '被引用图片', linked.length),
      stat('file-text', '引用来源', Object.keys(view.catalog.sources).length),
    ),
  )
  const dates = Array.from({ length: 14 }, (_, i) => {
    const d = new Date()
    d.setDate(d.getDate() + i - 13)
    return d
  })
  const values = dates.map(
    (d) => items.filter((i) => i.uploadedAt && stamp(i.uploadedAt) === stamp(d)).length,
  )
  const max = Math.max(...values, 1)
  const graph = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  graph.setAttribute('class', 'chart')
  graph.setAttribute('aria-label', '14 日内上传 ' + values.reduce((a, b) => a + b, 0) + ' 张')
  graph.setAttribute('role', 'img')
  for (const [i, d] of dates.entries()) {
    const x = ((i + 0.5) * 100) / 14,
      h = (105 * values[i]) / max
    const shape = (name, attrs, t = '') => {
      const n = document.createElementNS(graph.namespaceURI, name)
      for (const [key, val] of Object.entries(attrs)) n.setAttribute(key, val)
      n.textContent = t
      graph.append(n)
    }
    shape('rect', { x: x - 2 + '%', width: '4%', y: 122 - h, height: Math.max(1, h), rx: 4 })
    shape('text', { x: x + '%', y: 115 - h, 'text-anchor': 'middle' }, values[i])
    shape('text', { x: x + '%', y: 143, 'text-anchor': 'middle' }, d.getDate())
  }
  content.append(
    block(
      'box',
      el('h2', '', '近 14 天上传趋势'),
      graph,
      el('small', '', '按本地日期统计现存文件，含回收站。缺少时间的历史文件不参与统计。'),
    ),
  )
  if (live.some((i) => i.uploadedAt))
    content.append(
      block(
        'box',
        block(
          'split',
          el('h2', '', '最近上传'),
          btn('arrow-right', '查看全部', () => go('all'), 'inline'),
        ),
        strip(
          [...live]
            .filter((f) => f.uploadedAt)
            .sort((a, b) => Date.parse(b.uploadedAt) - Date.parse(a.uploadedAt))
            .slice(0, 14),
        ),
      ),
    )
}
function forgetSource(source) {
  const confirm = input('输入「确认解除」继续', 'confirmation')
  form(
    '解除这篇文章的引用？',
    [
      el('strong', '', source.title),
      note(
        '仅用于文章在其他地方被删除、迁移或撤回，且引用记录没有更新的情况。解除后这篇文章使用的 ' +
          source.images.length +
          ' 张图片将失去该来源的删除保护。原图和文章保持不变。',
        true,
      ),
      confirm,
    ],
    '解除引用',
    async (values) => {
      ensure(values.confirmation === '确认解除', '请核对文章后输入「确认解除」。')
      await provider.forget(source.key, view.catalog.revision)
      await reload()
      modal.close()
      message('已解除这条引用')
    },
    true,
  )
}
function references() {
  const byId = new Map(items.map((f) => [f.id, f]))
  const rows = Object.values(view.catalog.sources)
    .filter((s) =>
      [s.title, ...s.images.flatMap((id) => [id, byId.get(id)?.name])]
        .join(' ')
        .toLowerCase()
        .includes(query),
    )
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
  const list = block('box')
  for (const s of rows) {
    const files = s.images.map((id) => byId.get(id)).filter(Boolean)
    const row = sourceRow(s)
    if (files.length !== s.images.length)
      row.firstChild.append(
        el('small', 'warn', s.images.length - files.length + ' 张图片不在当前目录或已失效'),
      )
    row.append(
      strip(files),
      ib('unlink', '解除引用 · ' + s.title, () => forgetSource(s)),
    )
    list.append(row)
  }
  if (rows.length) content.append(list)
  else
    empty(
      content,
      query ? '没有匹配的引用' : '还没有文章引用',
      '在 OnePost 绑定这个图床，发布含图文章后刷新图库。',
    )
  content.append(
    block(
      'box stack',
      note(
        '仅显示 OnePost 登记的引用。公开文章可以跳转到源文件，私有目标只显示编号。博客园条目表示已提交交付。',
      ),
      block(
        'split',
        btn('settings', '连接说明', () => go('settings')),
        link(
          '打开 OnePost',
          window.SuiteAuth?.onepost || 'https://foxerw.github.io/onepost/',
          'btn primary',
        ),
      ),
    ),
  )
}
function settings() {
  const cfg = view.config,
    gh = provider.mode === 'github',
    preview = provider.mode === 'demo'
  const box = block('box stack', el('h2', '', '存储空间'), field('当前连接', provider.name))
  if (preview)
    box.append(
      note(
        '示例图片和操作只在当前页面有效。连接自己的 GitHub 公开仓库，或在自己的服务器部署 PicMoor。',
      ),
      btn('github', '连接 GitHub', connect, 'primary'),
    )
  else {
    if (gh)
      box.append(
        field('默认分支', cfg.branch),
        field('图片目录', cfg.dir),
        field('访问前缀', cfg.cdn || 'GitHub Raw'),
        note('图片、名称、相册、标签和引用索引均公开，历史版本也可见。', true),
        btn('github', '切换仓库', connect),
      )
    else
      box.append(
        field('访问地址', cfg.baseURL),
        field('允许来源', (cfg.allowedOrigins || []).join('、') || '仅同源'),
        field('最大边长', cfg.maxDimension + ' px'),
        field('允许格式', cfg.allowedTypes.join('、')),
      )
    box.append(
      field('单张上限', cfg.maxSizeMB + ' MiB'),
      field('已用空间（含回收站）', sizeOf(items)),
      note('令牌仅保存在此页面的内存中。刷新后需要重新连接。'),
      btn('log-out', '退出当前连接', logout, 'secondary warn'),
    )
  }
  const instructions = block(
    'box stack',
    el('h2', '', '连接 OnePost'),
    field('图片引用', preview ? '演示中' : cfg.references ? '可用' : '未开启'),
    note(
      server
        ? '在服务器配置独立的 uploadToken 和 allowedOrigins，开启 trackReferences 并重启。在 OnePost 的图床设置中填写服务器地址和上传令牌，检查并保存。请勿提供管理令牌。'
        : '在 OnePost 的图床设置中选择 GitHub，填写同一个图片仓库、默认分支、图片目录和访问前缀。使用对图床仓库有内容读写权限的账号。',
    ),
    el(
      'p',
      '',
      '发布后刷新图库，即可按图片或文章查看引用。已有文章需要重新发布。未登记的站外链接无法自动发现。',
    ),
    block(
      'split',
      link('部署与使用说明', 'https://github.com/foXerw/picmoor#readme', 'inline'),
      link(
        '打开 OnePost',
        window.SuiteAuth?.onepost || 'https://foxerw.github.io/onepost/',
        'btn primary',
      ),
    ),
  )
  content.append(box, instructions)
}
async function validateFile(f) {
  const sig = new Uint8Array(await f.slice(0, 12).arrayBuffer())
  const prefix = String.fromCharCode(...sig)
  const type = prefix.startsWith('\x89PNG\r\n\x1a\n')
    ? 'png'
    : prefix.startsWith('\xff\xd8\xff')
      ? 'jpeg'
      : /^GIF8[79]a/.test(prefix)
        ? 'gif'
        : prefix.startsWith('RIFF') && prefix.endsWith('WEBP')
          ? 'webp'
          : ''
  ensure(
    type &&
      f.type === 'image/' + type &&
      (!view.config.allowedTypes || view.config.allowedTypes.includes(type)),
    '文件格式不受支持。',
  )
  ensure(f.size && f.size <= view.config.maxSizeMB * 1048576, '文件过大。')
  const img = new Image()
  img.src = URL.createObjectURL(f)
  try {
    await img.decode()
  } catch {
    throw Error('无法读取图片。')
  } finally {
    URL.revokeObjectURL(img.src)
  }
}
function upload(files = []) {
  const preview = provider.mode === 'demo'
  const input = el('input')
  input.type = 'file'
  input.multiple = true
  input.hidden = true
  input.accept = 'image/png,image/jpeg,image/gif,image/webp'
  const list = block('stack queue')
  const choose = btn('cloud-upload', '选择图片，或拖入此处', () => input.click(), 'drop')
  choose.append(
    el('small', '', 'JPEG、PNG、GIF、WebP · 每张最大 ' + view.config.maxSizeMB + ' MiB'),
  )
  const send = btn(
    'cloud-upload',
    preview ? '添加到示例' : '确认公开上传',
    () =>
      run(async () => {
        const failed = []
        for (const f of files) {
          try {
            await validateFile(f)
            status.textContent = '正在上传 ' + f.name
            await provider.upload(f)
            view = await provider.load()
          } catch (e) {
            failed.push(f.name + ' · ' + e.message)
          }
        }
        const success = files.length - failed.length
        go('all')
        if (failed.length)
          show('已完成 ' + success + ' / ' + files.length, [
            note('部分文件未能确认，请刷新图库核对。', true),
            ...failed.map((t) => el('p', '', t)),
          ])
        else {
          modal.close()
          message('已处理 ' + success + ' 张图片')
        }
      }),
    'primary',
  )
  const status = el('small')
  status.role = 'status'
  const displayQueue = (next) => {
    files = Array.from(next)
    send.disabled = !files.length || files.length > 40
    list.replaceChildren(...files.slice(0, 40).map((f) => field(f.name, bytes(f.size))))
    status.textContent =
      files.length > 40
        ? '请一次选择最多 40 张图片。'
        : files.length
          ? '已选 ' + files.length + ' 张 · ' + sizeOf(files)
          : ''
  }
  input.onchange = () => displayQueue(input.files)
  choose.ondrop = (e) => {
    e.preventDefault()
    e.stopPropagation()
    displayQueue(e.dataTransfer.files)
  }
  displayQueue(files)
  show('上传图片', [
    input,
    choose,
    note(
      preview
        ? '仅用于本次预览，刷新页面后清空。'
        : '原图链接对所有人可见。请先移除隐私信息和照片定位。',
      !preview,
    ),
    list,
    status,
    block('form-end', btn('', '取消', close), send),
  ])
}
$('upload').onclick = () => upload()
document.addEventListener('keydown', (e) => {
  if (busy || !provider || modal.open) return
  if (e.key === 'Escape') {
    menu()
    selected.clear()
    selection()
  }
  if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && e.target.tagName !== 'INPUT') {
    e.preventDefault()
    if ($('search').disabled) go('all')
    $('search').focus()
  }
})
document.addEventListener('dragover', (e) => {
  if (e.dataTransfer.types.includes('Files')) {
    e.preventDefault()
    if (provider && !modal.open && !busy) $('drag').hidden = false
  }
})
document.addEventListener('dragleave', (e) => {
  if (!e.relatedTarget) $('drag').hidden = true
})
document.addEventListener('drop', (e) => {
  e.preventDefault()
  $('drag').hidden = true
  if (provider && !busy && !modal.open && e.dataTransfer.files.length) upload(e.dataTransfer.files)
})
document.addEventListener('paste', (e) => {
  if (provider && !busy && !modal.open && e.clipboardData.files.length) {
    e.preventDefault()
    upload(e.clipboardData.files)
  }
})
window.addEventListener('pageshow', (e) => {
  if (e.persisted && provider?.mode !== 'demo') logout()
})
if (server) $('gate').hidden = false
else
  run(async () => {
    await start(demo())
    // Only prefill the public repository and directory. No credential or CDN in the link.
    const params = new URLSearchParams(location.hash.slice(1))
    const repo = params.get('repo'),
      dir = params.get('dir')
    if (
      repo &&
      dir &&
      /^[a-z0-9-]+\/[a-z0-9_.-]+$/i.test(repo) &&
      /^[a-z0-9_/-]{1,110}$/i.test(dir)
    ) {
      connect()
      const controls = slot.querySelector('form').elements
      controls.repo.value = repo
      controls.dir.value = dir
      history.replaceState(null, '', location.pathname + location.search)
    }
  })
