/**
 * PZN widget: makes "Schedule a call" open the 1Mind chat on "Book a meeting" instead of the
 * schedule modal. Uses the 1Mind page SDK (window.onemind.v1.startConversation) because the chat
 * renders in a cross-origin iframe whose buttons the page cannot click. If a conversation is
 * already open it is reopened. If the SDK is missing or keeps rejecting, the normal schedule flow
 * runs.
 * Params (all optional): label (message sent to the chat), topic (chip id for the in-page
 * fallback), trigger (CSS selector).
 */
const DEFAULT_TOPIC = 'c85dbee4-c64d-47a7-b31c-bdfb34a5e80f';
const DEFAULT_LABEL = 'Book a meeting';
const DEFAULT_TRIGGER = 'a[href$="#schedule"], header .nav-cta';
const CHIP_SELECTOR = 'button[data-testid="widget-pre-conversation-topic"]';

// Latest widget per trigger, so a swapped-in variant replaces the previous one.
const activeWidgets = new Map();

// Set while re-firing a click so the normal schedule handler runs after a failed chat start.
let bypass = false;

export function resolveConfig(dataset = {}) {
  return {
    topic: (dataset.topic || '').trim() || DEFAULT_TOPIC,
    label: (dataset.label || '').trim() || DEFAULT_LABEL,
    trigger: (dataset.trigger || '').trim() || DEFAULT_TRIGGER,
  };
}

function matchesChip(button, { topic, label }) {
  const { conversationChipId, journeyTopicId } = button.dataset;
  if (conversationChipId === topic || journeyTopicId === topic) return true;
  return button.textContent.trim().toLowerCase() === label.toLowerCase();
}

// Fallback for a chat rendered in the page, an open shadow root, or a same-origin iframe.
// A cross-origin iframe (the 1Mind default) is unreachable, so it is simply not searched.
export function findChip(config, root = document) {
  const direct = [...root.querySelectorAll(CHIP_SELECTOR)].find((b) => matchesChip(b, config));
  if (direct) return direct;

  const nested = [];
  root.querySelectorAll('*').forEach((el) => {
    if (el.shadowRoot) nested.push(el.shadowRoot);
    if (el.tagName === 'IFRAME') {
      try {
        if (el.contentDocument) nested.push(el.contentDocument);
      } catch {
        // cross-origin frame: skip
      }
    }
  });
  return nested.reduce((found, next) => found || findChip(config, next), null);
}

function openScheduleFlow(cta) {
  bypass = true;
  try {
    cta.click();
  } finally {
    bypass = false;
  }
}

export default function decorate(widget) {
  const config = resolveConfig(widget.dataset);
  const firstBind = !activeWidgets.has(config.trigger);
  activeWidgets.set(config.trigger, { widget, config });
  if (!firstBind) return;

  // Capture phase so this runs before the default schedule handler.
  document.addEventListener('click', (e) => {
    if (bypass) return;
    const current = activeWidgets.get(config.trigger);
    // The variant was removed (e.g. back to default): leave the CTA to the baseline handler.
    if (!current?.widget.isConnected) return;
    const cta = e.target.closest(config.trigger);
    if (!cta || cta.getAttribute('aria-disabled') === 'true') return;

    const start = window.onemind?.v1?.startConversation;
    if (typeof start === 'function') {
      e.stopPropagation();
      e.preventDefault();
      // The first call runs synchronously (inside the executor) so it stays in the click gesture.
      // A visitor who already has a conversation gets it reopened: `input` is only accepted for a
      // new conversation, while start() with no arguments resumes the open one.
      new Promise((resolve) => { resolve(start({ input: current.config.label })); })
        .catch(() => start())
        .catch(() => openScheduleFlow(cta));
      return;
    }

    // No SDK: press the chat topic if it is reachable, else keep the normal schedule flow.
    const chip = findChip(current.config);
    if (!chip) return;
    e.stopPropagation();
    e.preventDefault();
    chip.click();
  }, true);
}
