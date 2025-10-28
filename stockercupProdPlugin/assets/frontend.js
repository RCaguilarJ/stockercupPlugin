// Debug inicial para confirmar que el archivo se carga
console.log('[STOCKERCUP] Script frontend.js cargado correctamente');

document.addEventListener("DOMContentLoaded", () => {
  console.log('[STOCKERCUP] DOMContentLoaded ejecutado');
  
  // Función para esperar a que los elementos existan (con timeout)
  function waitForElements() {
    return new Promise((resolve, reject) => {
      let attempts = 0;
      const maxAttempts = 20; // 10 segundos máximo
      
      const checkElements = () => {
        attempts++;
        const loader = document.getElementById("golf-loader")
        const list = document.getElementById("golf-leaderboard-list")
        const golfLeaderboard = window.golfLeaderboard
        
        console.log(`[STOCKERCUP] Intento ${attempts}/${maxAttempts} - Verificando elementos:`, {
          loader: !!loader,
          list: !!list,
          golfLeaderboard: !!golfLeaderboard
        })
        
        if (loader && list && golfLeaderboard) {
          console.log('[STOCKERCUP] ✅ TODOS los elementos encontrados')
          resolve({ loader, list, golfLeaderboard })
        } else if (attempts >= maxAttempts) {
          console.log('[STOCKERCUP] ❌ TIMEOUT - Elementos no encontrados después de 10 segundos')
          reject(new Error('Elementos no encontrados'))
        } else {
          console.log('[STOCKERCUP] ❌ Elementos faltantes, reintentando en 500ms...')
          setTimeout(checkElements, 500) // Reintentar cada 500ms
        }
      }
      checkElements()
    })
  }

  // Verificar que no estamos en modo standalone (conflicto con script.js)
  const roundSelect = document.getElementById('round-select')
  const standaloneList = document.getElementById('leaderboard-list')
  
  console.log('[STOCKERCUP] Verificando modo standalone:', {
    roundSelect: !!roundSelect,
    standaloneList: !!standaloneList
  })
  
  if (roundSelect && standaloneList) {
    console.log('[STOCKERCUP] No ejecutándose - detectado modo standalone, usando script.js')
    return
  }

  // Verificar que este es NUESTRO plugin específico
  const ourContainer = document.querySelector('.golf-leaderboard-container')
  console.log('[STOCKERCUP] Verificando nuestro contenedor:', !!ourContainer)
  
  if (!ourContainer) {
    console.log('[STOCKERCUP] No ejecutándose - contenedor no encontrado')
    return
  }

  console.log('[STOCKERCUP] Iniciando plugin stockercupProdPlugin...')

  // Esperar a que todos los elementos necesarios existan
  waitForElements().then(({ loader, list, golfLeaderboard }) => {
    console.log('[STOCKERCUP] Elementos recibidos del Promise:', {
      loader: loader,
      list: list, 
      golfLeaderboard: golfLeaderboard,
      loaderExists: !!loader,
      listExists: !!list,
      golfLeaderboardExists: !!golfLeaderboard
    })

    // VERIFICACIÓN ADICIONAL: Asegurar que realmente existen
    if (!loader || !list || !golfLeaderboard) {
      console.error('[STOCKERCUP] ❌ FALSO POSITIVO - Los elementos no existen realmente!')
      return
    }

    console.log('[STOCKERCUP] ✅ Verificación doble pasada, iniciando leaderboard')

    // Find the container for this specific instance
  const container = loader ? loader.closest('.golf-leaderboard-container') : null

    console.log('[STOCKERCUP] Container:', {
      container: !!container
    })

  // Store previous data to detect changes
  let previousDataHash = null
  // Store previous full results to compute actual position changes
  let previousResults = null

  // SNACKBAR: create element dynamically (was removed from PHP)
  const SNACKBAR_INTERVAL_MS = 60 * 1000 // repeat every 60s
  const SNACKBAR_VISIBLE_MS = 4500 // visible duration each time
  // If true, show a notification every time we fetch data from the API,
  // even if the leaderboard positions did not change. This satisfies the
  // request to "bring data from the API even if they don't renew".
  const NOTIFY_ON_EACH_FETCH = true
  // Interval id for periodic fetches
  let fetchIntervalId = null
  let snackbar = container ? container.querySelector('.golf-snackbar') : null
  let snackbarMessageEl = null
  let snackbarTimeEl = null
  const snackbarTimers = { hideTimeout: null, repeatInterval: null }

  function ensureSnackbar() {
    // If snackbar already created, return it
    if (snackbar) return snackbar

  console.log('[STOCKERCUP] ensureSnackbar: creating snackbar element')
    snackbar = document.createElement('div')
    snackbar.className = 'golf-snackbar'

    // Build internal structure: message + time
    snackbar.innerHTML = '<div class="golf-snackbar-message" aria-live="polite"></div>' +
                         '<div class="golf-snackbar-time" aria-hidden="true"></div>'

    // Cache references
    try {
      snackbarMessageEl = snackbar.querySelector('.golf-snackbar-message')
      snackbarTimeEl = snackbar.querySelector('.golf-snackbar-time')
    } catch (e) {
      snackbarMessageEl = null
      snackbarTimeEl = null
    }

    // Mount the snackbar inside the shortcode container so it stays bound to
    // the plugin area (user requested). If container is missing, fall back to body.
    let mountTarget = container || document.body
    try {
      mountTarget = container || document.body
    } catch (err) {
      // Extremely defensive: fallback to documentElement if body isn't writable
      mountTarget = document.documentElement
    }

    // Accessibility attributes and ensure visible display
    try {
      snackbar.setAttribute('role', 'status')
      snackbar.setAttribute('aria-live', 'polite')
      snackbar.setAttribute('aria-atomic', 'true')
      snackbar.style.display = 'inline-block'
    } catch (e) {
      console.debug('[STOCKERCUP] ensureSnackbar: could not set attributes', e)
    }

    console.log('[STOCKERCUP] ensureSnackbar: mountTarget is body (forced)')
    try {
      mountTarget.appendChild(snackbar)
      // record whether we're mounted inside the container (absolute) or on body (fixed)
      snackbar._mountedInContainer = (mountTarget !== document.body && mountTarget !== document.documentElement)
      // If we mounted inside the container ensure it can be the positioning ancestor
      if (snackbar._mountedInContainer) {
        try {
          const cs = window.getComputedStyle(container)
          if (cs && cs.position === 'static') {
            // store previous inline position so we can restore it later
            container.setAttribute('data-prev-position', container.style.position || '')
            container.style.position = 'relative'
            snackbar._containerPositionChanged = true
          }
        } catch (e) {
          // ignore
        }
      }
    } catch (err) {
      console.error('[STOCKERCUP] ensureSnackbar: failed to append snackbar to DOM', err)
    }

    // Ensure any CSS-driven transform does not get overridden by inline styles
    // and remove any stray inline transform after the entry transition completes.
    try {
      snackbar._onTransitionEnd = function (ev) {
        if (!ev || ev.target !== snackbar) return
        // When transform transition finishes, clear inline transform (if any)
        try {
          if (ev.propertyName && ev.propertyName.indexOf('transform') !== -1) {
            snackbar.style.transform = ''
          }
        } catch (e) {}
      }
      snackbar.addEventListener('transitionend', snackbar._onTransitionEnd)
    } catch (e) {
      // ignore
    }

    // The snackbar is appended to body but should visually sit over the
    // container; calculate a fixed position above the container and
    // recalculate on scroll/resize to avoid clipping by transformed parents.
    function positionSnackbarOverContainer(el) {
      if (!container || !el) return
      try {
        const rect = container.getBoundingClientRect()

        // Compute center of the container in viewport coordinates
        const rawCenterX = rect.left + rect.width / 2

        // Use clientWidth to avoid counting the scrollbar width (more stable)
        const viewportW = document.documentElement.clientWidth || window.innerWidth

        // Measure snackbar width to clamp the center position so that the
        // snackbar (which uses translateX(-50%) in CSS) never overflows.
        const sbWidth = Math.max(0, el.offsetWidth || 0)
        const margin = 8 // px padding from edges

  // Compute left in pixels so the snackbar is exactly centered.
  // If mounted inside the container, compute left relative to container width.
  let leftPx
  if (el._mountedInContainer) {
    // center inside container: compute center coordinates
    const leftRel = Math.round((rect.width - sbWidth) / 2)
    const minLeft = 0
    const maxLeft = Math.max(minLeft, Math.round(rect.width - sbWidth))
    leftPx = Math.round(Math.max(minLeft, Math.min(leftRel, maxLeft)))
  } else {
    // left relative to viewport
    const rawLeft = Math.round(rawCenterX - Math.round(sbWidth / 2))
    const minLeft = margin
    const maxLeft = Math.max(minLeft, viewportW - sbWidth - margin)
    leftPx = Math.round(Math.max(minLeft, Math.min(rawLeft, maxLeft)))
  }

        // distance from viewport bottom to container bottom
        const distanceFromViewportBottom = Math.max(0, window.innerHeight - rect.bottom)

        // Compute fixed/sticky overlap offset (search only visible fixed/sticky elements)
        let extra = 0
        try {
          const nodes = document.querySelectorAll('body *')
          for (let i = 0; i < nodes.length; i++) {
            const node = nodes[i]
            const style = window.getComputedStyle(node)
            if (!style) continue
            if (style.position === 'fixed' || style.position === 'sticky') {
              const r = node.getBoundingClientRect()
              if (r.width === 0 || r.height === 0) continue
              const threshold = 12
              if ((r.bottom >= window.innerHeight - threshold && r.top < window.innerHeight) || (r.top <= window.innerHeight && r.bottom >= window.innerHeight - threshold)) {
                extra = Math.max(extra, r.height)
              }
            }
          }
        } catch (e) {
          extra = 0
        }

        const bottomPx = Math.max(10, distanceFromViewportBottom + 10 + (extra || 0))

        // Avoid repeatedly changing transform (this triggers CSS animations
        // and causes jitter on scroll). Only update left/bottom when the
        // values change meaningfully (>1px).
        if (el._mountedInContainer) {
          // Position absolutely inside the container at the bottom (previous behavior).
          el.style.position = 'absolute'
          // center horizontally using left:50% + translateX(-50%) (handled by CSS)
          const prevLeft = el.getAttribute('data-prev-left')
          if (!prevLeft) {
            try { el.style.left = '50%' } catch (e) {}
            el.setAttribute('data-prev-left', '50%')
          }
          // bottom relative to container: use bottomPx clamped to minimum
          const bottomForContainer = Math.max(6, 10)
          const prevBottom = parseFloat(el.getAttribute('data-prev-bottom') || NaN)
          if (isNaN(prevBottom) || Math.abs(prevBottom - bottomForContainer) > 1) {
            el.style.bottom = `${bottomForContainer}px`
            el.setAttribute('data-prev-bottom', String(bottomForContainer))
          }
          // ensure transform uses horizontal centering only
          try { el.style.transform = 'translateX(-50%) translateY(0) scale(1)' } catch (e) {}
        } else {
          // Fixed positioning in viewport (mounted on body)
          el.style.position = 'fixed'
          const prevLeft = parseFloat(el.getAttribute('data-prev-left') || NaN)
          if (isNaN(prevLeft) || Math.abs(prevLeft - leftPx) > 1) {
            el.style.left = `${leftPx}px`
            el.setAttribute('data-prev-left', String(leftPx))
          }
          const prevBottom = parseFloat(el.getAttribute('data-prev-bottom') || NaN)
          if (isNaN(prevBottom) || Math.abs(prevBottom - bottomPx) > 1) {
            el.style.bottom = `${bottomPx}px`
            el.setAttribute('data-prev-bottom', String(bottomPx))
          }
        }
      } catch (e) {
        console.log('[STOCKERCUP] positionSnackbarOverContainer failed', e)
      }
    }

    // Always set up the handler when we have a container to align over.
    if (container) {
      // initial position
      positionSnackbarOverContainer(snackbar)

      // Wrap the position call with requestAnimationFrame to batch updates
      let _rafId = null
      const rafWrapper = () => {
        if (_rafId != null) return
        _rafId = requestAnimationFrame(() => {
          try {
            positionSnackbarOverContainer(snackbar)
          } finally {
            _rafId = null
          }
        })
      }

      // cancel function to allow cleanup
      const cancelRaf = () => {
        if (_rafId != null) {
          cancelAnimationFrame(_rafId)
          _rafId = null
        }
      }

      // store handler and cancel for later removal
      snackbar._positionHandler = rafWrapper
      snackbar._cancelRaf = cancelRaf
      // always listen for window resize
      window.addEventListener('resize', rafWrapper)
      if (snackbar._mountedInContainer) {
        // inside container: observe container size changes instead of global scroll
        try {
          if ('ResizeObserver' in window) {
            const ro = new ResizeObserver(() => rafWrapper())
            try { ro.observe(container) } catch (e) {}
            snackbar._resizeObserver = ro
          }
        } catch (e) {}
      } else {
        // mounted on body: track scroll (capture) to reposition relative to viewport
        window.addEventListener('scroll', rafWrapper, true)
      }
    }

    return snackbar
  }

  function showSnackbar(message, durationMs = SNACKBAR_VISIBLE_MS) {
  console.log('[STOCKERCUP] showSnackbar called with message:', message)
    try {
      const el = ensureSnackbar()
      if (!el) { console.debug('[STOCKERCUP] showSnackbar: no snackbar element (container missing)'); return }
      // clear any pending hide
      if (snackbarTimers.hideTimeout) {
        clearTimeout(snackbarTimers.hideTimeout)
        snackbarTimers.hideTimeout = null
      }

      // Ensure position is calculated BEFORE adding the 'show' class so the
      // enter animation uses the correct centered position. Some browsers may
      // not have correct measurements immediately (fonts/images), so we also
      // schedule a couple of quick re-checks after show to catch late reflows.
      try {
        if (typeof positionSnackbarOverContainer === 'function') {
          try { positionSnackbarOverContainer(el) } catch (e) {}
          // force reflow to ensure CSS transition starts from correct position
          void el.offsetWidth
          setTimeout(() => { try { positionSnackbarOverContainer(el) } catch (e) {} }, 50)
          setTimeout(() => { try { positionSnackbarOverContainer(el) } catch (e) {} }, 250)
        }
      } catch (e) {}

      // Set message combined with full time (e.g. "Leaderboard updated - 13:15:51")
      try {
        const now = new Date()
        const timeStrFull = now.toLocaleTimeString() // includes seconds in most locales
        if (snackbarMessageEl) {
          snackbarMessageEl.textContent = `${message} - ${timeStrFull}`
        } else {
          el.textContent = `${message} - ${timeStrFull}`
        }
        // hide the separate time element (we're combining into one line)
        if (snackbarTimeEl) {
          try { snackbarTimeEl.style.display = 'none' } catch (e) {}
        }
      } catch (e) {
        // fallback to message only
        if (snackbarMessageEl) snackbarMessageEl.textContent = message
        else el.textContent = message
      }

      // trigger show (guarded)
      try { el.classList.add('show') } catch (e) { console.debug('[STOCKERCUP] showSnackbar: classList.add failed', e) }

      // auto-hide after given duration. If durationMs === 0 or null, make
      // the snackbar persistent (do not auto-hide).
      if (durationMs && durationMs > 0) {
        snackbarTimers.hideTimeout = setTimeout(() => {
          try { el.classList.remove('show') } catch (e) { console.debug('[STOCKERCUP] showSnackbar: classList.remove failed', e) }
          snackbarTimers.hideTimeout = null
        }, durationMs)
      } else {
        // persistent: ensure visible and leave no hide timeout
        snackbarTimers.hideTimeout = null
      }
    } catch (err) {
      console.error('[STOCKERCUP] showSnackbar: unexpected error', err)
    }
  }

  // Test cycle: show 60s, hide 60s, then after that refresh table and show again 60s
  const testCycle = { active: false, tHide: null, tRefreshShow: null, tFinalHide: null }

  function stopTestCycle() {
    testCycle.active = false
    console.debug('[STOCKERCUP] stopTestCycle called')
    if (testCycle.tHide) { clearTimeout(testCycle.tHide); testCycle.tHide = null }
    if (testCycle.tRefreshShow) { clearTimeout(testCycle.tRefreshShow); testCycle.tRefreshShow = null }
    if (testCycle.tFinalHide) { clearTimeout(testCycle.tFinalHide); testCycle.tFinalHide = null }
    if (snackbarTimers.hideTimeout) { clearTimeout(snackbarTimers.hideTimeout); snackbarTimers.hideTimeout = null }
    if (snackbar) {
      try { snackbar.classList.remove('show') } catch (e) {}
      // remove any positioning listeners added when we pinned to the container
      try {
        if (snackbar._positionHandler) {
          window.removeEventListener('resize', snackbar._positionHandler)
          // remove scroll only if we added it (mounted on body)
          try {
            if (!snackbar._mountedInContainer) {
              window.removeEventListener('scroll', snackbar._positionHandler, true)
            }
          } catch (e) {}
          if (typeof snackbar._cancelRaf === 'function') {
            try { snackbar._cancelRaf() } catch (e) { console.debug('[STOCKERCUP] stopTestCycle: error cancelling raf', e) }
            delete snackbar._cancelRaf
          }
          delete snackbar._positionHandler
        }
        // Disconnect any ResizeObserver we created
        if (snackbar._resizeObserver) {
          try { snackbar._resizeObserver.disconnect() } catch (e) {}
          try { delete snackbar._resizeObserver } catch (e) {}
        }
        // Remove transitionend handler if present
        if (snackbar._onTransitionEnd) {
          try { snackbar.removeEventListener('transitionend', snackbar._onTransitionEnd) } catch (e) {}
          try { delete snackbar._onTransitionEnd } catch (e) {}
        }
        // Restore container inline position if we modified it
        try {
          if (snackbar._containerPositionChanged && container) {
            const prev = container.getAttribute('data-prev-position') || ''
            try { container.style.position = prev } catch (e) {}
            try { container.removeAttribute('data-prev-position') } catch (e) {}
            delete snackbar._containerPositionChanged
          }
        } catch (e) {}
      } catch (e) {
        console.debug('[STOCKERCUP] stopTestCycle: error removing position handlers', e)
      }
    }
  }

  function startTestCycle(message) {
    // prevent overlapping cycles
    if (testCycle.active) return
    testCycle.active = true
    console.debug('[STOCKERCUP] startTestCycle starting with message:', message)
    // Show immediately for 60s
    showSnackbar(message, 60 * 1000)

    // After 60s (when it hides), wait 60s then refresh and show again for 60s
    testCycle.tHide = setTimeout(() => {
      // ensure hidden
      if (snackbar) snackbar.classList.remove('show')

      // after 60s of being hidden, refresh and show again
      testCycle.tRefreshShow = setTimeout(() => {
        try {
          // full refresh of the table
          renderLeaderboard()
        } catch (err) {
          console.error('[STOCKERCUP] Error triggering refresh during test cycle:', err)
        }
        // show again for 60s
        showSnackbar(message, 60 * 1000)

        // final cleanup after this last show
        testCycle.tFinalHide = setTimeout(() => {
          testCycle.active = false
          if (snackbar) snackbar.classList.remove('show')
        }, 60 * 1000)
      }, 60 * 1000)
    }, 60 * 1000)
  }

  // Expose test helpers to window for manual testing in DevTools
  try {
    window.stockercup_test = window.stockercup_test || {}
    window.stockercup_test.showSnackbar = showSnackbar
    window.stockercup_test.startTestCycle = startTestCycle
    window.stockercup_test.stopTestCycle = stopTestCycle
    console.debug('[STOCKERCUP] Test API exposed: window.stockercup_test')
  } catch (e) {
    // ignore
  }

    // Small debounce helper to avoid too many recalculations
    function debounce(fn, wait = 100) {
      let t
      return (...args) => {
        clearTimeout(t)
        t = setTimeout(() => fn.apply(null, args), wait)
      }
    }

    // Ensure we run enforcement on resize, but debounced to avoid churn
    try {
      window.addEventListener('resize', debounce(() => { try { enforceResponsiveInlineStyles() } catch (e) {} }, 100))
    } catch (e) {
      console.debug('[STOCKERCUP] could not attach resize listener for enforceResponsiveInlineStyles', e)
    }

    // Create a simple hash of the data to detect changes
    function createDataHash(results) {
      if (!results || !Array.isArray(results)) return null
      return results.map(player => {
        const roundData = player.rounds[player.rounds.length - 1] || {}
        return `${player.position}-${player.name}-${roundData.score || player.score || '-'}-${roundData.thru || '-'}`
      }).join('|')
    }

  // Limit visible players to 5, then enable scrolling
  const applyScrollAfterFive = debounce(() => {
    if (!list) return

    const cards = list.querySelectorAll(".golf-leaderboard-card")
    if (cards.length === 0) {
      list.style.maxHeight = ""
      list.style.overflowY = ""
      return
    }

    if (cards.length <= 5) {
      // If 5 or fewer, don't constrain height
      list.style.maxHeight = ""
      list.style.overflowY = ""
      return
    }

    // Measure the space from the top of the first card to the bottom of the fifth
    const firstTop = cards[0].offsetTop
    const fifthBottom = cards[4].offsetTop + cards[4].offsetHeight
    const visibleHeight = Math.max(0, fifthBottom - firstTop)

    // Apply max-height so only ~5 cards are visible; scroll to see the rest
    list.style.maxHeight = `${visibleHeight}px`
    list.style.overflowY = "auto"
  }, 80)

  // Force inline centering styles for .name on small viewports (mobile).
  // This helps override theme CSS or late-loaded styles that otherwise
  // prevent the mobile centering we want. We remove the inline styles on
  // larger viewports to allow desktop CSS to control the layout.
  function forceCenterNamesOnMobile() {
    try {
      const vw = document.documentElement.clientWidth || window.innerWidth
      const isMobile = vw <= 480
      const nodes = document.querySelectorAll('.golf-leaderboard-card .name, .leaderboard-card .name')
      nodes.forEach(el => {
        if (!el || !el.style) return
        if (isMobile) {
          el.style.justifySelf = 'center'
          el.style.textAlign = 'center'
          el.style.justifyContent = 'center'
          el.style.marginLeft = '0'
          el.style.paddingRight = '0'
          el.style.display = 'flex'
          el.style.alignItems = 'center'
          el.style.overflow = 'hidden'
          el.style.whiteSpace = 'nowrap'
          el.style.textOverflow = 'ellipsis'
        } else {
          // clear inline styles so CSS rules take over on desktop
          el.style.justifySelf = ''
          el.style.textAlign = ''
          el.style.justifyContent = ''
          el.style.marginLeft = ''
          el.style.paddingRight = ''
          el.style.display = ''
          el.style.alignItems = ''
          el.style.overflow = ''
          el.style.whiteSpace = ''
          el.style.textOverflow = ''
        }
      })
    } catch (e) {
      console.debug('[STOCKERCUP] forceCenterNamesOnMobile error', e)
    }
  }

  // Enforce responsive inline styles for widths that produce layout fractures
  // This acts as a fallback when theme CSS overrides the plugin rules.
  // It applies targeted inline grid rules for mobile and the 1200-1400px range
  // and clears them on other widths so native CSS takes over.
  function enforceResponsiveInlineStyles() {
    try {
      const vw = document.documentElement.clientWidth || window.innerWidth
      const isMobile = vw <= 480
      const isMidRange = vw >= 1200 && vw <= 1400
      const cards = document.querySelectorAll('.golf-leaderboard-card .card-content, .leaderboard-card .card-content')
      const containerEl = document.querySelector('.golf-leaderboard-container')

      cards.forEach(el => {
        if (!el || !el.style) return
        if (isMobile) {
          el.style.display = 'grid'
          el.style.gridTemplateAreas = '"pos img name right-top" "pos img name right-bottom"'
          el.style.gridTemplateColumns = '44px 36px minmax(120px, 1fr) minmax(56px, 0.8fr)'
          el.style.columnGap = '12px'
          el.style.gridAutoRows = 'auto'
          el.style.alignItems = 'center'
          el.style.padding = '8px 10px'
          el.style.overflow = 'hidden'
        } else if (isMidRange) {
          // keep layout fluid but constrained for the 1200-1400px problematic band
          el.style.display = 'grid'
          el.style.gridTemplateColumns = 'clamp(40px, 4%, 64px) clamp(36px, 4%, 64px) minmax(160px, 1fr) clamp(56px, 8%, 96px) clamp(56px, 8%, 96px)'
          el.style.columnGap = 'clamp(8px, 1.2vw, 18px)'
          el.style.padding = '8px 14px'
          el.style.alignItems = 'center'
        } else {
          // clear any inline enforcement to return control to CSS
          el.style.display = ''
          el.style.gridTemplateAreas = ''
          el.style.gridTemplateColumns = ''
          el.style.columnGap = ''
          el.style.gridAutoRows = ''
          el.style.alignItems = ''
          el.style.padding = ''
          el.style.overflow = ''
        }
      })

      if (containerEl && containerEl.style) {
        if (isMidRange) {
          // enforce a reasonable max width so the leaderboard column doesn't become too wide
          containerEl.style.maxWidth = '540px'
        } else if (isMobile) {
          containerEl.style.maxWidth = '100%'
        } else {
          containerEl.style.maxWidth = ''
        }
      }

      // always keep name centering in sync
      try { forceCenterNamesOnMobile() } catch (e) {}
    } catch (e) {
      console.debug('[STOCKERCUP] enforceResponsiveInlineStyles error', e)
    }
  }

  function showLoader() {
    if (loader) loader.style.display = "block"
  }

  function hideLoader() {
    if (loader) loader.style.display = "none"
  }

  function formatName(fullName) {
    const [lastName = "", firstName = ""] = fullName.split(", ")
    return `${firstName.charAt(0)}. ${lastName}`.toUpperCase()
  }

  function renderLeaderboard() {
    showLoader()

    const data = new FormData()
    data.append("action", "get_leaderboard_data")
    data.append("nonce", golfLeaderboard.nonce)

    fetch(golfLeaderboard.ajax_url, {
      method: "POST",
      body: data,
    })
      .then((response) => response.json())
      .then((data) => {
        if (!data.results) {
          throw new Error("No data received")
        }

        const results = data.results
        const photoMap = data.roster

        // Check if data has changed
  const currentDataHash = createDataHash(results)
  const isFirstLoad = previousDataHash === null
  const hasDataChanged = previousDataHash !== null && previousDataHash !== currentDataHash
        
  // Update previous data hash
  previousDataHash = currentDataHash

        console.log("[v0] Debug info:", data.debug)
        console.log("[v0] Photo map:", photoMap)
        console.log("[v0] Photo debug details:", data.debug.photo_debug)
        console.log("[v0] Roster sample:", data.debug.roster_sample)
        console.log("[v0] First player photo check:", {
          player: results[0]?.name,
          cardId: results[0]?.member_card_id,
          hasPhoto: results[0]?.has_photo,
          photoUrl: results[0]?.photo_url,
        })

        if (list) {
          list.innerHTML = ""

          results.forEach((player, index) => {
            const cardId = String(player.member_card_id)
            const displayName = formatName(player.name)

            let photoURL = photoMap[cardId]

            if (!photoURL) {
              console.log(`[v0] No photo found for ${player.name} (ID: ${cardId})`)
              console.log(`[v0] Available photo map keys:`, Object.keys(photoMap))
              console.log(`[v0] Looking for card ID: "${cardId}" (type: ${typeof cardId})`)

              // Create initials from name for fallback
              const nameParts = player.name.split(", ")
              const lastName = nameParts[0] || ""
              const firstName = nameParts[1] || ""
              const initials = `${firstName.charAt(0)}${lastName.charAt(0)}`.toUpperCase()
              photoURL = `https://ui-avatars.com/api/?name=${encodeURIComponent(initials)}&background=8BC34A&color=fff&rounded=true&size=56`
            } else {
              console.log(`[v0] Photo found for ${player.name}: ${photoURL}`)
            }

            // Calculate cumulative score and thru
            let cumulativeScore = 0
            let thru = "-"
            let latestRoundNumber = 1
            
            // Sum up all rounds up to and including the current round
            for (let i = 0; i < player.rounds.length; i++) {
              const round = player.rounds[i]
              if (round.score) {
                // Parse the score (handle +, -, E format)
                let scoreValue = 0
                if (round.score === 'E' || round.score === '-') {
                  scoreValue = 0
                } else if (typeof round.score === 'string') {
                  scoreValue = parseInt(round.score.replace('+', ''))
                } else {
                  scoreValue = round.score
                }
                cumulativeScore += scoreValue
              }
              
              // Get thru from the latest round with proper formatting
              if (i === player.rounds.length - 1) {
                latestRoundNumber = i + 1
                const rawThru = round.thru || "-"
                
                // Format: "Thru R# F" or "Thru R# 12"
                // Check if round is finished (thru = 18 or thru = "F" or thru = "*")
                if (rawThru === 'F' || rawThru === '*' || rawThru === '18' || rawThru === 18) {
                  thru = `R${latestRoundNumber} F`
                } else if (rawThru !== '-') {
                  thru = `R${latestRoundNumber} ${rawThru}`
                } else {
                  thru = `R${latestRoundNumber} -`
                }
              }
            }
            
            // Format cumulative score
            let score = cumulativeScore === 0 ? 'E' : 
                       (cumulativeScore > 0 ? '+' + cumulativeScore : cumulativeScore.toString())

            let scoreClass = "even"
            if (score.toString().startsWith("-")) scoreClass = "negative"
            else if (score.toString().startsWith("+")) scoreClass = "positive"

            const card = document.createElement("div")
            card.className = "golf-leaderboard-card"

            card.innerHTML = `
                        <div class="card-content">
                            <div class="position-box">${player.position}</div>
                            <img src="${photoURL}" class="leaderboard-img" alt="Photo of ${displayName}" 
                                 onerror="console.log('[v0] Image failed to load:', this.src); this.src='https://ui-avatars.com/api/?name=${encodeURIComponent(player.name)}&background=95a5a6&color=fff&rounded=true&size=56'"
                                 onload="console.log('[v0] Image loaded successfully:', this.src)">
                            <div class="name">${displayName}</div>
                            <span class="score ${scoreClass}">${score}</span>
                            <span class="thru">Thru ${thru}</span>
                        </div>
                    `

            list.appendChild(card)
          })
          // After rendering cards, enforce scroll-after-5
          // Use rAF to ensure layout is calculated
          requestAnimationFrame(() => { applyScrollAfterFive(); try { forceCenterNamesOnMobile() } catch(e) {} ; try { enforceResponsiveInlineStyles() } catch(e) {} })
        }

        // Show only if data has changed and it's not the initial load
        if (isFirstLoad) {
          // store previous results snapshot for future diffs
          previousResults = results.map(r => ({ id: r.member_card_id, name: r.name, position: r.position }))
          // Optionally notify on first successful fetch
          if (NOTIFY_ON_EACH_FETCH) {
            try { showSnackbar('Leaderboard updated', SNACKBAR_VISIBLE_MS) } catch (e) {}
          }
        } else if (hasDataChanged) {
          // compute position changes between previousResults and current results
          const changes = []
          try {
            const prevMap = new Map((previousResults || []).map(p => [String(p.id || p.name), p]))
            results.forEach(r => {
              const key = String(r.member_card_id || r.name)
              const prev = prevMap.get(key)
              if (prev && typeof prev.position !== 'undefined' && prev.position !== r.position) {
                changes.push({ name: r.name, from: prev.position, to: r.position })
              }
            })
          } catch (err) {
            console.error('[STOCKERCUP] Error computing position changes:', err)
          }

          let message = 'Leaderboard updated'
          if (changes.length > 0) {
            // build a concise message listing up to 4 changes
            const list = changes.slice(0, 4).map(c => `${c.name} ${c.from}→${c.to}`)
            message = `Positions changed: ${list.join(', ')}`
            if (changes.length > 4) message += ` (+${changes.length - 4} more)`
          }

          // If there are position changes, start the test cycle (show 1min, hide 1min, then refresh+show 1min)
          if (changes.length > 0) {
            const msg = message
            // start test cycle only if not already active
            if (typeof startTestCycle === 'function') startTestCycle(msg)
          } else {
            // no changes -> ensure any running test cycle is stopped
            try { if (typeof stopTestCycle === 'function') stopTestCycle() } catch (e) {}
          }

          // update snapshot for next comparison
          previousResults = results.map(r => ({ id: r.member_card_id, name: r.name, position: r.position }))
        } else {
          // No position changes detected. If configured, still notify that
          // we fetched fresh data from the API.
          if (NOTIFY_ON_EACH_FETCH) {
            try { showSnackbar('Leaderboard updated', SNACKBAR_VISIBLE_MS) } catch (e) {}
          }
        }

        hideLoader()
      })
      .catch((error) => {
        console.error("Error loading leaderboard:", error)
        hideLoader()
        if (list) {
          list.innerHTML =
            '<div style="text-align: center; padding: 20px; color: #e74c3c;">Error loading leaderboard data</div>'
        }
      })
  }

  // Initial load
  renderLeaderboard()

  // Start periodic refresh every SNACKBAR_INTERVAL_MS so the UI fetches
  // fresh data and (if configured) shows the snackbar every minute.
  try {
    if (fetchIntervalId == null) {
      fetchIntervalId = setInterval(() => {
        try { renderLeaderboard() } catch (e) { console.error('[STOCKERCUP] periodic render error', e) }
      }, SNACKBAR_INTERVAL_MS)
      console.debug('[STOCKERCUP] Started periodic fetch every', SNACKBAR_INTERVAL_MS, 'ms')
    }
  } catch (e) {
    console.debug('[STOCKERCUP] Error starting periodic fetch', e)
  }

  // Auto-start disabled here: the snackbar test cycle will be triggered
  // automatically when the API returns position changes (see renderLeaderboard()).
  console.debug('[STOCKERCUP] Auto-start disabled on load; will start when API reports changes')

  
  


  // Handle window resize for responsive layout
  window.addEventListener("resize", () => {
    // Re-render cards for mobile/desktop layout
    const cards = document.querySelectorAll(".golf-leaderboard-card")
    cards.forEach((card) => {
      const position = card.querySelector(".position-box")?.textContent
      const img = card.querySelector(".leaderboard-img")
      const name = card.querySelector(".name")?.textContent
      const scoreEl = card.querySelector(".score")
      const scoreClass = scoreEl?.className.replace("score", "").trim()
      const score = scoreEl?.textContent
      const thruEl = card.querySelector(".thru")
      const thru = thruEl?.textContent?.replace("Thru ", "")

      card.innerHTML = `
                <div class="card-content">
                    <div class="position-box">${position}</div>
                    ${img ? img.outerHTML : ""}
                    <div class="name">${name}</div>
                    <span class="score ${scoreClass}">${score}</span>
                    <span class="thru">Thru ${thru}</span>
                </div>
            `
    })
    // Recalculate the constraint on resize
    applyScrollAfterFive()
    try { forceCenterNamesOnMobile() } catch (e) {}
  })

  // Recalculate when images inside the list finish loading (captures image load events)
  if (list) {
    list.addEventListener(
      "load",
      (e) => {
        if (e.target && e.target.tagName === "IMG") {
          applyScrollAfterFive()
        }
      },
      true // use capture to catch IMG load events
    )

    // Observe DOM changes to re-apply when cards are added/removed
    const observer = new MutationObserver(() => applyScrollAfterFive())
    observer.observe(list, { childList: true, subtree: true })
  }
  
  }) // Cierre del Promise.then()
  .catch(error => {
    console.error('[STOCKERCUP] Error esperando elementos:', error)
  })
})
