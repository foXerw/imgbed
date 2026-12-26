// Loaded only in a suite build. The trusted broker URL is fixed at packaging time.
;(() => {
  const auth = '__ORIGIN__'
  const sites = '__SITES__'
  const links = new Map()
  const connections = new WeakSet(),
    selected = new WeakMap()
  const create = (tag, text) => {
    const n = document.createElement(tag)
    n.textContent = text
    return n
  }
  const send = (channel, version, payload, signal) =>
    fetch(auth + (payload ? '/api' : '/session'), {
      method: 'POST',
      credentials: sites ? 'omit' : 'include',
      cache: 'no-store',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: signal || AbortSignal.timeout(60000),
      headers: {
        'Content-Type': 'application/json',
        'X-Suite-Channel': channel,
        ...(sites ? { 'X-Suite-Link': links.get(channel) || '' } : {}),
        ...(version ? { 'X-Suite-Session': version } : {}),
      },
      body: JSON.stringify(payload || {}),
    })
  function mount(form, input, channel, onChange) {
    const previous = form.querySelector('[data-suite]')
    if (previous) {
      previous.dispose()
      previous.remove()
    }
    const container = create('div', '')
    container.dataset.suite = channel
    const status = create('small', '正在检查共享登录…')
    status.role = 'status'
    const actions = create('div', ''),
      toggle = create('button', '使用此账号'),
      refresh = create('button', '刷新'),
      link = create('a', 'GitHub 登录与授权 ↗')
    toggle.type = refresh.type = 'button'
    toggle.hidden = true
    link.href = auth + '/'
    link.target = '_blank'
    link.rel = 'noopener noreferrer'
    const bridge = create('button', '连接共享账号')
    bridge.type = 'button'
    let popup
    bridge.onclick = () => {
      popup = window.open(
        auth + '/connect?channel=' + channel,
        '_blank',
        'popup,width=620,height=660',
      )
      status.textContent = popup ? '正在连接账号中心…' : '请允许打开账号中心弹窗，然后重试。'
    }
    const receive = async (e) => {
      if (
        !popup ||
        e.source !== popup ||
        e.origin !== auth ||
        e.data?.type !== 'suite-connect' ||
        e.data.channel !== channel
      )
        return
      popup = null
      if (!/^[a-zA-Z0-9_-]{43}\.[a-zA-Z0-9_-]{43}$/.test(e.data.link)) {
        status.textContent = '请先在账号中心登录并授权仓库，再点「连接共享账号」。'
        return
      }
      links.set(channel, e.data.link)
      await check()
    }
    if (sites) {
      window.addEventListener('message', receive)
      actions.append(link, bridge, toggle)
    } else actions.append(link, toggle, refresh)
    container.append(status, actions)
    const head = form.querySelector('.cross')
    if (head) head.after(container)
    else form.prepend(container)
    const hide = [
      input.closest('label'),
      ...Array.from(
        form.querySelectorAll('[name=remember], [name=enable], #remember, #rememberNew'),
      ).map((e) => e.closest('label')),
    ]
    const required = input.required
    const apply = (connection) => {
      if (connection) selected.set(form, connection)
      else selected.delete(form)
      input.disabled = !!connection
      input.required = !connection && required
      input.value = ''
      for (const label of hide) if (label) label.classList.toggle('suite-hidden', !!connection)
      toggle.textContent = connection ? '改用令牌' : '使用此账号'
      onChange?.()
    }
    let current,
      sequence = 0,
      disposed = false
    const describe = () => {
      status.textContent =
        (selected.has(form) ? '正在使用 ' : '可使用 ') +
        '@' +
        current.login +
        ' · ' +
        current.repos.join('、') +
        (channel === 'pages' ? ' · 请先在 GitHub 开启 Pages' : '')
    }
    toggle.onclick = () => {
      if (selected.has(form)) {
        apply(null)
        describe()
        return
      }
      if (!current) return
      const { version } = current
      const connection = Object.freeze({
        request: (path, method, body, signal) =>
          send(channel, version, { path, method, body }, signal),
      })
      connections.add(connection)
      apply(connection)
      if (form.elements.repo && !form.elements.repo.value && current.repos.length === 1)
        form.elements.repo.value = current.repos[0]
      describe()
    }
    async function check() {
      if (disposed) return
      if (!form.isConnected) {
        container.dispose()
        return
      }
      const call = ++sequence
      let result
      try {
        const r =
          sites && !links.has(channel)
            ? { status: 401 }
            : await send(channel, null, null, AbortSignal.timeout(8000))
        if (r.ok) result = await r.json()
        else if (r.status !== 401) throw Error()
      } catch {
        if (call === sequence) status.textContent = '共享服务暂不可用，可继续使用令牌。'
        return
      }
      if (call !== sequence || disposed) return
      if (current?.version !== result?.version && selected.has(form)) apply(null)
      current = result
      if (sites) {
        bridge.hidden = !!current?.repos.length
        if (!current) links.delete(channel)
      }
      toggle.hidden = !current?.repos.length
      if (!current)
        status.textContent = sites
          ? '首次使用请先登录并授权仓库。已登录可直接连接，或填写令牌。'
          : '可在 GitHub 登录后返回此页，或直接填写令牌。'
      else if (!current.repos.length)
        status.textContent = '@' + current.login + ' · 请先在账号中心为此应用选择仓库。'
      else describe()
    }
    refresh.onclick = check
    container.dispose = () => {
      disposed = true
      window.removeEventListener('focus', check)
      window.removeEventListener('message', receive)
      if (selected.has(form)) apply(null)
    }
    window.addEventListener('focus', check)
    check()
  }
  Object.defineProperty(window, 'SuiteAuth', {
    value: Object.freeze({
      mount,
      auth,
      images: sites?.images || auth.replace('https://auth.', 'https://images.'),
      onepost: sites?.post || auth.replace('https://auth.', 'https://post.'),
      selected: (form) => selected.get(form),
      valid: (c) => connections.has(c),
    }),
  })
})()
