export function ensure(ok, message) {
  if (!ok) throw Error(message)
}
const imagePath = (path) => /\.(?:jpe?g|png|gif|webp|avif|svg)$/i.test(path)
const validSHA = (value) => typeof value === 'string' && /^[a-f0-9]{40}$/.test(value)
const encodePath = (path) => path.split('/').map(encodeURIComponent).join('/')
const catalogFile = '.imgbed/media.v1.json',
  refFile = '.imgbed/references.v1.json'
const to64 = (bytes) => {
  let out = ''
  for (let i = 0; i < bytes.length; i += 24576)
    out += btoa(String.fromCharCode(...bytes.subarray(i, i + 24576)))
  return out
}
const read64 = (value) => Uint8Array.from(atob(value), (c) => c.charCodeAt(0))
const now = () => new Date().toISOString()
const userErrors = {
  401: '凭证无效，请检查令牌。',
  403: '访问被拒绝，请检查仓库权限或请求限额。',
  404: '未找到仓库、分支或文件。',
  409: '图库已变更或存在引用，请刷新后重试。',
  413: '文件超过服务限制。',
  415: '图片格式不受支持。',
  422: '写入冲突或分支受保护，请刷新并检查权限。',
  429: '请求过于频繁或上传繁忙，请稍后再试。',
  507: '图库或引用索引已满，请联系管理员。',
}
async function send(url, method, headers, body, shared) {
  const req = {
    headers,
    method,
    credentials: 'omit',
    cache: 'no-store',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(60000),
  }
  if (body instanceof FormData) req.body = body
  else if (body) {
    headers['Content-Type'] = 'application/json'
    req.body = JSON.stringify(body)
  }
  let res
  try {
    res = shared
      ? await shared.request(new URL(url).pathname + new URL(url).search, method, body, req.signal)
      : await fetch(url, req)
  } catch {
    throw Error(
      method === 'GET' ? '网络连接失败，请检查地址后重试。' : '写入结果未知，请刷新核对。',
    )
  }
  if (shared && [401, 403].includes(res.status))
    throw Error('请到共享账号中心重新登录或检查 PicMoor 仓库授权。')
  if (!res.ok) throw Error(userErrors[res.status] || '请求失败 · HTTP ' + res.status)
  return res.status === 204 ? null : res.json()
}
export function selfHosted(token) {
  ensure(token && !/^(github_pat_|gh[pousr]_)/.test(token), '请使用 PicMoor 管理令牌。')
  ensure(
    location.protocol === 'https:' ||
      ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname),
    '请通过 HTTPS 访问管理后台。',
  )
  const request = (path, body) =>
    send('/api/admin/' + path, body ? 'POST' : 'GET', { 'X-Auth-Token': token }, body)
  return {
    mode: 'server',
    name: '自托管图库',
    async load() {
      const result = await request('library')
      result.files = (result.files || []).map((f) => ({ ...f, src: '/' + encodePath(f.id) }))
      return result
    },
    edit: (op, revision) => request('edit', { ...op, revision }),
    forget: (key, revision) => request('unlink', { key, revision }),
    async upload(file) {
      const form = new FormData()
      form.append('file', file)
      return request('upload', form)
    },
  }
}
const apply = (meta, op) => {
  for (const id of op.ids) {
    const info = meta[id] || {}
    if (op.action === 'purge') delete meta[id]
    else if (op.action === 'trash') meta[id] = { ...info, trashedAt: now() }
    else if (op.action === 'restore') meta[id] = { ...info, trashedAt: '' }
    else if (op.action === 'edit') {
      const updated = { ...info }
      for (const field of ['album', 'name', 'tags', 'favorite'])
        if (op[field] !== undefined) updated[field] = op[field]
      meta[id] = updated
    }
  }
}
function checkEdit(view, op) {
  const used = new Set(Object.values(view.catalog.sources).flatMap((s) => s.images))
  ensure(op.ids.length && op.ids.length <= 200, '请选择 1 到 200 张图片。')
  for (const id of op.ids) {
    ensure(
      view.files.some((f) => f.id === id),
      '图片已变更，请刷新。',
    )
    if (['trash', 'purge'].includes(op.action))
      ensure(!used.has(id), '有文章引用这些图片，无法删除。')
    if (op.action === 'purge') ensure(view.catalog.images[id]?.trashedAt, '请先移入回收站。')
  }
}
export function github({ repo, token, dir, cdn }) {
  repo = repo
    .trim()
    .replace(/^https:\/\/github\.com\//i, '')
    .replace(/\/$/, '')
    .replace(/\.git$/i, '')
  dir = dir.trim().replace(/\/+$/, '')
  cdn = cdn.trim().replace(/\/+$/, '')
  ensure(
    /^[a-z0-9][a-z0-9-]{0,38}\/[a-z0-9_-][a-z0-9_.-]{0,99}$/i.test(repo),
    '请填写 用户名/仓库名。',
  )
  const shared = globalThis.SuiteAuth?.valid(token) ? token : null
  ensure(
    shared || /^github_pat_[a-zA-Z0-9_]{20,250}$/.test(token),
    '请使用 GitHub 细粒度访问令牌。',
  )
  ensure(
    dir.length <= 110 && dir.split('/').every((d) => /^[a-zA-Z0-9_-]+$/.test(d)),
    '存储目录仅支持英文、数字、短横线、下划线和路径分隔符。',
  )
  if (cdn) {
    const url = new URL(cdn)
    ensure(
      url.protocol === 'https:' &&
        !url.username &&
        !url.password &&
        !/[?#\s]/.test(cdn) &&
        !cdn.includes(token),
      '请填写不含凭据和参数的 HTTPS 地址。',
    )
  }
  ensure(!repo.includes(token) && !dir.includes(token), '请勿将令牌填入仓库或目录')
  const api = (path, body, method) =>
    send(
      'https://api.github.com/' + path,
      method || (body ? 'POST' : 'GET'),
      shared ? {} : { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' },
      body,
      shared,
    )
  const root = 'repos/' + repo + '/'
  let pinned, view
  const inspect = async () => {
    const user = await api('user')
    const r = await api('repos/' + repo)
    ensure(
      r.full_name?.toLowerCase() === repo.toLowerCase() &&
        r.owner?.id === user.id &&
        r.owner.type === 'User' &&
        Number.isSafeInteger(user.id) &&
        user.id > 0 &&
        r.visibility === 'public' &&
        r.private === false &&
        r.fork === false &&
        r.permissions?.push &&
        !r.archived &&
        !r.disabled,
      '仅限本人拥有、已初始化、可写且未派生的公开仓库。',
    )
    const branch = r.default_branch
    ensure(
      Number.isSafeInteger(r.id) && r.id > 0 && branch && !branch.includes('..'),
      '仓库或分支无效。',
    )
    const binding = [user.id, r.id, branch].join(':')
    ensure(!pinned || binding === pinned, '仓库或分支已更换，请重新连接。')
    pinned = binding
    const b = await api(root + 'branches/' + encodeURIComponent(branch))
    ensure(
      b.name === branch && validSHA(b.commit?.sha) && validSHA(b.commit.commit?.tree?.sha),
      '无法确认默认分支。',
    )
    return { branch, head: b.commit.sha, tree: b.commit.commit.tree.sha }
  }
  const load = async () => {
    const { branch, head, tree } = await inspect()
    const listing = await api(root + 'git/trees/' + tree + '?recursive=1')
    ensure(
      listing.truncated === false && Array.isArray(listing.tree),
      '仓库目录不完整，已停止操作。',
    )
    const entries = new Map(listing.tree.map((v) => [v.path, v]))
    for (const parent of [
      '.imgbed',
      ...dir.split('/').map((_, i) =>
        dir
          .split('/')
          .slice(0, i + 1)
          .join('/'),
      ),
    ]) {
      ensure(
        !entries.has(parent) || entries.get(parent).mode === '040000',
        '上级路径不是普通目录。',
      )
    }
    async function index(path, field) {
      const file = entries.get(path)
      if (!file) return {}
      ensure(
        file.mode === '100644' && validSHA(file.sha) && file.size <= 6 * 1024 * 1024,
        '图库索引不是普通文件或超过 6 MiB。',
      )
      const blob = await api(root + 'git/blobs/' + file.sha)
      ensure(blob.sha === file.sha && blob.encoding === 'base64', '索引版本不一致。')
      const doc = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(read64(blob.content)))
      ensure(
        doc.version === 1 &&
          Object.keys(doc).length === 2 &&
          doc[field] &&
          typeof doc[field] === 'object' &&
          !Array.isArray(doc[field]),
        '图库索引格式有误，请核对文件。',
      )
      return doc[field]
    }
    const images = await index(catalogFile, 'images'),
      sources = await index(refFile, 'sources')
    for (const [key, s] of Object.entries(sources))
      ensure(
        /^[0-9a-f]{64}$/.test(key) &&
          s?.key === key &&
          Array.isArray(s.images) &&
          s.images.every((i) => typeof i === 'string' && imagePath(i)),
        '引用索引不完整，无法安全操作。',
      )
    const baseURL = cdn || 'https://raw.githubusercontent.com/' + repo + '/' + head
    const files = listing.tree
      .filter(
        (f) =>
          f.mode === '100644' &&
          validSHA(f.sha) &&
          imagePath(f.path) &&
          f.path.startsWith(dir + '/') &&
          !f.path.split('/').some((n) => n.startsWith('.')),
      )
      .map((f) => ({
        id: f.path,
        size: f.size,
        url: baseURL + '/' + encodePath(f.path),
        uploadedAt: images[f.path]?.added || null,
        sha: f.sha,
      }))
    view = {
      config: { repo, branch, dir, cdn, baseURL, references: true, maxSizeMB: 10 },
      files,
      catalog: { images, sources, revision: head },
      tree,
      entries,
    }
    return view
  }
  // A single fast-forward commits metadata and any file additions/removals.
  // A competing edit (including a reference change) makes the ref update fail.
  async function commit(images, changes, revision, sources) {
    const { branch, head, tree } = await inspect()
    ensure(head === revision && tree === view.tree, '仓库刚刚有更新，请刷新后重试。')
    const content =
      JSON.stringify(sources ? { version: 1, sources } : { version: 1, images }) + '\n'
    ensure(new TextEncoder().encode(content).length <= 6 * 1024 * 1024, '元数据超过 6 MiB。')
    const updated = await api(root + 'git/trees', {
      base_tree: tree,
      tree: [
        ...changes,
        { path: sources ? refFile : catalogFile, type: 'blob', mode: '100644', content },
      ],
    })
    ensure(validSHA(updated.sha), '目录提交失败。')
    const next = await api(root + 'git/commits', {
      message: 'Update PicMoor library',
      tree: updated.sha,
      parents: [head],
    })
    ensure(validSHA(next.sha), '提交失败。')
    const result = await api(
      root + 'git/refs/heads/' + encodePath(branch),
      { sha: next.sha, force: false },
      'PATCH',
    )
    ensure(result.object?.sha === next.sha, '分支状态未知，请刷新核对。')
  }
  return {
    mode: 'github',
    name: repo,
    load,
    async forget(key, revision) {
      const sources = structuredClone(view.catalog.sources)
      ensure(Object.hasOwn(sources, key), '引用已变化，请刷新。')
      delete sources[key]
      await commit(null, [], revision, sources)
    },
    async edit(op, revision) {
      checkEdit(view, op)
      const images = structuredClone(view.catalog.images)
      apply(images, op)
      const changes =
        op.action === 'purge'
          ? op.ids.map((path) => ({ path, type: 'blob', mode: '100644', sha: null }))
          : []
      await commit(images, changes, revision)
    },
    async upload(file) {
      const bytes = new Uint8Array(await file.arrayBuffer())
      const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
      const id =
        dir +
        '/' +
        Array.from(digest, (b) => b.toString(16).padStart(2, '0')).join('') +
        '.' +
        (file.type.split('/')[1] === 'jpeg' ? 'jpg' : file.type.split('/')[1])
      const changes = []
      const old = view.entries.get(id)
      if (old) {
        ensure(
          old.mode === '100644' && old.size === bytes.length && validSHA(old.sha),
          '同名文件冲突。',
        )
        const data = await api(root + 'git/blobs/' + old.sha)
        ensure(
          data.sha === old.sha &&
            data.encoding === 'base64' &&
            data.content.replace(/\s/g, '') === to64(bytes),
          '同名文件内容不符，已阻止覆盖。',
        )
        if (!view.catalog.images[id]?.trashedAt) return
      } else {
        const { head } = await inspect()
        ensure(head === view.catalog.revision, '仓库已改变，请刷新。')
        const b = await api(root + 'git/blobs', { content: to64(bytes), encoding: 'base64' })
        ensure(validSHA(b.sha), '图片上传失败。')
        changes.push({ path: id, type: 'blob', mode: '100644', sha: b.sha })
      }
      const images = structuredClone(view.catalog.images)
      images[id] = { name: file.name, added: now(), ...images[id], trashedAt: '' }
      await commit(images, changes, view.catalog.revision)
    },
  }
}

export function demo() {
  const catalog = { version: 1, images: {}, sources: {}, revision: 1 }
  const files = []
  const examples = [
    ['lake', '山间湖畔', '自然风光', 87197],
    ['arch', '白色几何', '建筑空间', 56865],
    ['flower', '春日花园', '生活片段', 69152],
    ['ocean', '海面微光', '自然风光', 39155],
    ['dune', '纪念碑谷', '自然风光', 74385],
    ['desk', '窗边的工作室', '建筑空间', 63885],
    ['forest', '林间光影', '自然风光', 119035],
    ['japan', '京都傍晚', '城市漫游', 99895],
    ['succulent', '午后仙人掌', '生活片段', 27740],
    ['bridge', '金门大桥', '城市漫游', 69368],
    ['winter', '雪峰星夜', '自然风光', 81720],
    ['coffee', '手冲咖啡', '生活片段', 48991],
    ['tokyo', '东京街头', '城市漫游', 141811],
    ['alps', '群山之间', '自然风光', 99158],
    ['coast', '落日海岸', '自然风光', 53571],
    ['road', '山野之路', '自然风光', 63578],
  ]
  examples.forEach(([key, name, album, size], i) => {
    const id = 'samples/' + key + '.jpg'
    files.push({
      id,
      size,
      url: new URL(id, location.href).href,
      uploadedAt: new Date(Date.now() - (i * i * 5 + 2) * 3600000).toISOString(),
    })
    catalog.images[id] = {
      name: name + '.jpg',
      album,
      tags: [album.slice(0, 2), '摄影'],
      favorite: [0, 2, 7, 10].includes(i),
      trashedAt: i === 15 ? now() : '',
    }
  })
  for (const [key, title, idx] of [
    ['a', '穿越山谷的三天', [0, 4, 6, 13]],
    ['b', '夏日旅行手记', [0, 2, 3, 7, 8]],
    ['c', '从工作室到城市街角', [1, 5, 7, 11, 12]],
    ['d', '我收藏的自然色彩', [0, 6, 10]],
  ]) {
    catalog.sources[key] = {
      key,
      title,
      images: idx.map((i) => files[i].id),
      updatedAt: now(),
      link: '',
    }
  }
  const view = { files, catalog, config: { maxSizeMB: 10, references: true } }
  return {
    name: '示例空间',
    mode: 'demo',
    async load() {
      return view
    },
    async forget(key) {
      delete catalog.sources[key]
    },
    async edit(op) {
      checkEdit(view, op)
      if (op.action === 'purge')
        for (const id of op.ids) {
          const i = files.findIndex((f) => f.id === id)
          if (files[i].url.startsWith('blob:')) URL.revokeObjectURL(files[i].url)
          files.splice(i, 1)
        }
      apply(catalog.images, op)
    },
    async upload(file) {
      const id = 'demo/' + crypto.randomUUID() + '.' + file.name.split('.').at(-1)
      files.unshift({ id, url: URL.createObjectURL(file), size: file.size, uploadedAt: now() })
      catalog.images[id] = { name: file.name }
    },
    close() {
      for (const f of files) if (f.url.startsWith('blob:')) URL.revokeObjectURL(f.url)
    },
  }
}
