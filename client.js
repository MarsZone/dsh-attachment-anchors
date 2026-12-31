/**
 * Attachment anchors.
 *
 * The composer keeps pasted images in a draft rail with no textual trace, so a
 * later "the second image" cannot be resolved. This module watches for images
 * pasted or dropped into the composer and writes a numbered anchor into the
 * draft itself, e.g. `【附图2: image.png】`, keeping the anchor and the sent
 * message in one piece of text.
 *
 * It also renders a numbered strip in the composer dock — one pill per current
 * draft attachment, in draft order — so the Nth thumbnail can be named without
 * counting. Clicking a pill writes that anchor at the caret, which is how a
 * drifted number (an attachment removed after its anchor was written) is fixed
 * without retyping.
 *
 * Seams used (all public):
 *   - slot `conversation.composer.dock` (session-scoped list; the host's own
 *     stats pills register there too)
 *   - standard session props `useInput` (InputState) and `inputActions`
 *   - `inputActions.captureInsertion()` + `insertText(text, span)`
 */

window.__ModuleLoader__.load({
  id: 'dsh-attachment-anchors',
  factory(require) {
    /** Time allowed for the composer to admit the pasted files before counting them. */
    const SETTLE_MS = 250

    /** Client dictionary namespace; also the slot's locale seat. */
    const NS = 'attachment-anchors'

    /** Composer-dock strings; the anchor text itself stays Chinese, as it is data. */
    const STRINGS = {
      zh: {
        label: '附图',
        pill: '第 {n} 张附件：点击把【附图{n}】写进草稿',
        aria: '第 {n} 张附件',
      },
      en: {
        label: 'Fig.',
        pill: 'Attachment {n} — click to insert its anchor',
        aria: 'Attachment {n}',
      },
    }

    /** Client Session-service source label for the draft hold; visible through `retainInfo`. */
    const HOLD_SOURCE = 'attachmentAnchorsDraft'

    /** @param {InputState} state - live composer input state. @returns {number} admitted attachment count. */
    const selectAttachmentCount = state => state.attachmentIds.length

    /** @param {object} state - live Session snapshot. @returns {boolean} whether the Session was removed. */
    const selectRemoved = state => state.removed === true

    /** Fallback for hosts whose standard props omit `useSession`; never calls a Hook. */
    const useNoSession = () => false

    /**
     * Browser image files of one paste or drop payload, in payload order.
     * @param {FileList | undefined} list - clipboard or data-transfer files.
     * @returns {File[]} files whose media type is an image.
     */
    function imageFilesOf(list) {
      const files = []
      if (!list) return files
      for (const file of list) {
        if (!file || typeof file.name !== 'string') continue
        if ((file.type || '').startsWith('image/')) files.push(file)
      }
      return files
    }

    /** Resolve one localized seat without letting a missing dictionary blank the UI. */
    function localize(t, key, fallback, values) {
      if (typeof t !== 'function') return fallback
      try {
        const text = t(key, values)
        return typeof text === 'string' && text !== '' && text !== key ? text : fallback
      } catch (error) {
        return fallback
      }
    }

    /**
     * Keep one Session reference per Session whose draft still carries attachments.
     *
     * DSH 0.2.2-rc.5 retires a Session scope as soon as its last retaining view
     * goes away, and that teardown releases the composer shell together with the
     * draft's image files and preview URLs: the text draft survives a Session
     * switch, the images do not. Holding a reference of our own keeps the shell
     * alive while images are waiting to be sent; the hold is dropped as soon as
     * the draft no longer has attachments, the Session leaves the catalog, or the
     * plugin unloads. `connection: false` is inert on rc.5, and newer hosts that
     * implement the draft hold themselves use it to skip the event stream.
     *
     * @param {object} sessions - the Client `ctx.sessions` service.
     * @returns {{ sync: (sessionId: string | undefined, count: number, removed: boolean) => void, releaseMissing: (listed: object) => void, releaseAll: () => void }}
     */
    function createDraftHold(sessions) {
      /** @type {Map<string, { ready?: Promise<unknown>, release: () => void }>} */
      const held = new Map()

      /** @param {string} sessionId - Session whose reference should be released. */
      const release = sessionId => {
        const reference = held.get(sessionId)
        if (reference === undefined) return
        held.delete(sessionId)
        try {
          reference.release()
        } catch (error) {
          console.info('[attachment-anchors] draft hold release skipped: ' + error)
        }
      }

      /** @param {string} sessionId - Session whose draft has attachments. */
      const hold = sessionId => {
        if (held.has(sessionId)) return
        try {
          const reference = sessions.retain(sessionId, { source: HOLD_SOURCE, connection: false })
          held.set(sessionId, reference)
          // A failed initial open leaves nothing to hold; forget the reference so
          // a later render can try again.
          Promise.resolve(reference.ready).catch(() => {
            if (held.get(sessionId) === reference) release(sessionId)
          })
        } catch (error) {
          console.info('[attachment-anchors] draft hold skipped: ' + error)
        }
      }

      return {
        /**
         * Reconcile one Session's hold with its live draft.
         * @param {string | undefined} sessionId - current Session, absent outside a Session.
         * @param {number} count - admitted attachment count.
         * @param {boolean} removed - whether the Session was removed.
         */
        sync(sessionId, count, removed) {
          if (sessionId === undefined || sessionId === '') return
          if (count > 0 && removed !== true) hold(sessionId)
          else release(sessionId)
        },
        /** @param {object} listed - the Session-list `byId` map. */
        releaseMissing(listed) {
          for (const sessionId of [...held.keys()]) {
            if (listed[sessionId] === undefined) release(sessionId)
          }
        },
        releaseAll() {
          for (const sessionId of [...held.keys()]) release(sessionId)
        },
      }
    }

    /**
     * Styles ride the component so unmounting removes them; every color and radius
     * is a host theme token with a literal fallback, matching the dock's stats
     * pills.
     */
    const STRIP_CSS = `
    [data-attachment-anchors] {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: calc(var(--dsh-content-font-size-secondary, 13px) - 1px);
      line-height: calc(20px + var(--dsh-content-font-delta-secondary, 0px));
    }
    [data-attachment-anchors] > [data-attachment-anchors-label] {
      color: var(--dsw-alias-label-tertiary, #9aa0a6);
    }
    [data-attachment-anchors] > button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-width: 20px;
      padding: 1px 6px;
      border: none;
      border-radius: var(--dsw-radius-sm, 4px);
      background: transparent;
      color: var(--dsw-alias-label-tertiary, #9aa0a6);
      font: inherit;
      font-variant-numeric: tabular-nums;
      line-height: inherit;
      white-space: nowrap;
      cursor: pointer;
    }
    @media (hover: hover) {
      [data-attachment-anchors] > button:hover {
        background: var(--dsw-alias-interactive-bg-hover, rgba(127, 127, 127, 0.12));
        color: var(--dsw-alias-label-secondary, #61666d);
      }
    }
    `

    const React = require('react')

    /**
     * Invisible composer companion plus the numbered strip: it observes pastes
     * and drops to anchor the images the composer just accepted, and shows one
     * number per attachment in draft order.
     */
    function AnchorsInner(props) {
      const { useInput, inputActions, useSession, sessionId, hold, t } = props
      const attached = useInput(selectAttachmentCount)
      // The dock slot supplies `useSession`; keep the component usable on hosts
      // that only provide the input props.
      const useRemoved = typeof useSession === 'function' ? useSession : useNoSession
      const removed = useRemoved(selectRemoved)
      const actionsRef = React.useRef(inputActions)
      const countRef = React.useRef(attached)

      actionsRef.current = inputActions
      countRef.current = attached

      // Deliberately no cleanup: unmounting here means the user switched away,
      // and the whole point of the hold is to outlive that switch. It is
      // released by the next mounted sync, by catalog removal, or by unload.
      React.useEffect(() => {
        if (hold !== undefined) hold.sync(sessionId, attached, removed)
      }, [hold, sessionId, attached, removed])

      React.useEffect(() => {
        const doc = document

        /**
         * Write the anchors for one paste batch once the composer has settled.
         * @param {{ before: number, files: File[] }} batch - count before the paste and its image files.
         */
        const flush = batch => {
          const added = Math.max(0, countRef.current - batch.before)
          const take = Math.min(added, batch.files.length)
          if (take === 0) return
          const actions = actionsRef.current
          if (!actions) return
          const anchors = []
          for (let index = 0; index < take; index += 1) {
            anchors.push(`【附图${batch.before + index + 1}: ${batch.files[index].name}】`)
          }
          try {
            const span = actions.captureInsertion()
            const inserted = actions.insertText(`${anchors.join(' ')} `, span)
            console.info(`[attachment-anchors] ${inserted ? 'added' : 'skipped'} ${anchors.join(' ')}`)
          } catch (error) {
            // A changed draft or a locked editor is not worth disturbing the composer for.
            console.info('[attachment-anchors] skipped: ' + error)
          }
        }

        /** @param {File[]} files - image files of one gesture. */
        const schedule = files => {
          if (files.length === 0) return
          const batch = { before: countRef.current, files }
          setTimeout(() => flush(batch), SETTLE_MS)
        }

        const onPaste = event => {
          if (event.defaultPrevented || !event.clipboardData) return
          schedule(imageFilesOf(event.clipboardData.files))
        }
        const onDrop = event => {
          if (!event.dataTransfer) return
          schedule(imageFilesOf(event.dataTransfer.files))
        }

        doc.addEventListener('paste', onPaste, true)
        doc.addEventListener('drop', onDrop, true)
        return () => {
          doc.removeEventListener('paste', onPaste, true)
          doc.removeEventListener('drop', onDrop, true)
        }
      }, [])

      /** @param {number} index - 1-based draft position of the attachment. */
      const writeAnchor = index => {
        const actions = actionsRef.current
        if (!actions) return
        try {
          const span = actions.captureInsertion()
          actions.insertText(`【附图${index}】 `, span)
        } catch (error) {
          console.info('[attachment-anchors] strip insert skipped: ' + error)
        }
      }

      if (attached <= 0) return null

      const pills = []
      for (let index = 1; index <= attached; index += 1) {
        pills.push(React.createElement('button', {
          key: index,
          type: 'button',
          title: localize(t, 'pill', `第 ${index} 张附件：点击把【附图${index}】写进草稿`, { n: index }),
          'aria-label': localize(t, 'aria', `第 ${index} 张附件`, { n: index }),
          // Keep the caret inside the editor so captureInsertion still sees it.
          onMouseDown: event => { event.preventDefault() },
          onClick: () => { writeAnchor(index) },
        }, String(index)))
      }
      return React.createElement(React.Fragment, null,
        React.createElement('style', { key: 'css' }, STRIP_CSS),
        React.createElement('span', { key: 'strip', 'data-attachment-anchors': 'strip' },
          React.createElement('span', { key: 'label', 'data-attachment-anchors-label': 'label' },
            localize(t, 'label', '附图')),
          pills))
    }

    /**
     * Guard so a slot without the session input props renders nothing instead of throwing.
     * @param {object} props - slot props.
     * @returns {null | React.ReactElement} the observing component, when its seams exist.
     */
    function AttachmentAnchors(props) {
      const usable = typeof props.useInput === 'function' && props.inputActions !== undefined
      if (!usable) {
        console.info('[attachment-anchors] composer slot has no session input props; inactive')
        return null
      }
      return React.createElement(AnchorsInner, props)
    }

    return {
      inject: ['slots', 'sessions', 'locale'],
      apply(ctx) {
        if (ctx.locale && typeof ctx.locale.register === 'function') {
          ctx.effect(() => ctx.locale.register(NS, STRINGS), 'attachment-anchors: dictionaries')
        }
        const hold = createDraftHold(ctx.sessions)
        ctx.effect(() => () => hold.releaseAll(), 'attachment-anchors: draft holds')
        ctx.effect(() => {
          const unsubscribe = ctx.sessions.list.subscribe(() => {
            hold.releaseMissing(ctx.sessions.list.getSnapshot().byId)
          })
          return unsubscribe
        }, 'attachment-anchors: draft hold catalog')
        ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
          name: 'conversation.composer.dock',
          id: 'attachment-anchors',
          order: 90,
          locale: NS,
        }, props => React.createElement(AttachmentAnchors, { ...props, hold })))
      },
    }
  },
})
