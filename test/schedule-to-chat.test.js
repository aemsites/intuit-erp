import {
  afterEach, beforeEach, describe, expect, it, vi,
} from 'vitest';

const TOPIC = 'c85dbee4-c64d-47a7-b31c-bdfb34a5e80f';

function chipMarkup(text = 'Book a meeting') {
  return `<button type="button" data-testid="widget-pre-conversation-topic"
    data-conversation-chip-id="${TOPIC}" data-journey-topic-id="${TOPIC}">${text}</button>`;
}

function setup({ chat = '', widgetAttached = true } = {}) {
  document.body.innerHTML = `
    <header><a class="nav-cta" href="/x#schedule">Schedule a call</a></header>
    <main><a id="cta" href="#schedule">Schedule a call</a></main>
    <div id="chat">${chat}</div>`;
  const widget = document.createElement('div');
  if (widgetAttached) document.body.append(widget);
  return widget;
}

function click(selector) {
  const event = new MouseEvent('click', { bubbles: true, cancelable: true });
  document.querySelector(selector).dispatchEvent(event);
  return event;
}

let mod;

beforeEach(async () => {
  vi.resetModules();
  mod = await import('../widgets/pzn/schedule-to-chat/schedule-to-chat.js');
});

afterEach(() => {
  document.body.innerHTML = '';
  delete window.onemind;
  vi.restoreAllMocks();
});

describe('schedule-to-chat with the 1Mind SDK', () => {
  it('starts the conversation with the label and suppresses the schedule flow', () => {
    const widget = setup();
    const start = vi.fn().mockResolvedValue({ status: 'started' });
    window.onemind = { v1: { startConversation: start } };
    mod.default(widget);

    const event = click('#cta');
    expect(start).toHaveBeenCalledWith({ input: 'Book a meeting' });
    expect(event.defaultPrevented).toBe(true);
  });

  it('uses a custom label from the widget params', () => {
    const widget = setup();
    widget.dataset.label = 'Talk to sales';
    const start = vi.fn().mockResolvedValue({});
    window.onemind = { v1: { startConversation: start } };
    mod.default(widget);

    click('#cta');
    expect(start).toHaveBeenCalledWith({ input: 'Talk to sales' });
  });

  it('prefers the SDK over a reachable chat button', () => {
    const widget = setup({ chat: chipMarkup() });
    const chipSpy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', chipSpy);
    const start = vi.fn().mockResolvedValue({});
    window.onemind = { v1: { startConversation: start } };
    mod.default(widget);

    click('#cta');
    expect(start).toHaveBeenCalledTimes(1);
    expect(chipSpy).not.toHaveBeenCalled();
  });

  it('reopens the existing conversation when input is refused', async () => {
    const widget = setup();
    const start = vi.fn()
      .mockRejectedValueOnce(new Error('The conversation has already started.'))
      .mockResolvedValueOnce({});
    window.onemind = { v1: { startConversation: start } };
    mod.default(widget);
    const scheduleHandler = vi.fn((e) => e.preventDefault());
    document.querySelector('#cta').addEventListener('click', scheduleHandler);

    click('#cta');
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(start).toHaveBeenCalledTimes(2);
    expect(start).toHaveBeenNthCalledWith(1, { input: 'Book a meeting' });
    expect(start).toHaveBeenNthCalledWith(2);
    expect(scheduleHandler).not.toHaveBeenCalled();
  });

  it('falls back to the schedule flow when the SDK rejects', async () => {
    const widget = setup();
    window.onemind = { v1: { startConversation: vi.fn().mockRejectedValue(new Error('not ready')) } };
    mod.default(widget);
    const scheduleHandler = vi.fn((e) => e.preventDefault());
    document.querySelector('#cta').addEventListener('click', scheduleHandler);

    const event = click('#cta');
    expect(event.defaultPrevented).toBe(true);
    expect(scheduleHandler).not.toHaveBeenCalled();
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(scheduleHandler).toHaveBeenCalledTimes(1);
  });

  it('falls back to the schedule flow when the SDK throws synchronously', async () => {
    const widget = setup();
    window.onemind = { v1: { startConversation: vi.fn(() => { throw new Error('boom'); }) } };
    mod.default(widget);
    const scheduleHandler = vi.fn((e) => e.preventDefault());
    document.querySelector('#cta').addEventListener('click', scheduleHandler);

    click('#cta');
    await new Promise((resolve) => { setTimeout(resolve, 0); });
    expect(scheduleHandler).toHaveBeenCalledTimes(1);
  });

  it('does nothing once the widget is removed', () => {
    const widget = setup();
    const start = vi.fn().mockResolvedValue({});
    window.onemind = { v1: { startConversation: start } };
    mod.default(widget);
    widget.remove();

    const event = click('#cta');
    expect(start).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});

describe('schedule-to-chat config', () => {
  it('falls back to the Book a meeting defaults', () => {
    expect(mod.resolveConfig({})).toEqual({
      topic: TOPIC,
      label: 'Book a meeting',
      trigger: 'a[href$="#schedule"], header .nav-cta',
    });
    expect(mod.resolveConfig({ topic: ' abc ', label: 'Talk', trigger: '.x' }))
      .toEqual({ topic: 'abc', label: 'Talk', trigger: '.x' });
  });
});

describe('schedule-to-chat click handling', () => {
  it('presses the chat topic and suppresses the default schedule flow', () => {
    const widget = setup({ chat: chipMarkup() });
    const chip = document.querySelector('[data-testid="widget-pre-conversation-topic"]');
    const spy = vi.fn();
    chip.addEventListener('click', spy);
    mod.default(widget);

    const event = click('#cta');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  it('also handles the nav CTA', () => {
    const widget = setup({ chat: chipMarkup() });
    const spy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', spy);
    mod.default(widget);

    click('header .nav-cta');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('leaves the normal schedule flow alone when the chat topic is not there', () => {
    const widget = setup();
    mod.default(widget);

    const event = click('#cta');
    expect(event.defaultPrevented).toBe(false);
  });

  it('leaves the normal schedule flow alone once the widget is removed', () => {
    const widget = setup({ chat: chipMarkup() });
    const spy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', spy);
    mod.default(widget);
    widget.remove();

    const event = click('#cta');
    expect(spy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('ignores clicks that are not on a schedule trigger', () => {
    const widget = setup({ chat: chipMarkup() });
    const spy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', spy);
    mod.default(widget);

    document.body.insertAdjacentHTML('beforeend', '<a id="other" href="#pricing">Pricing</a>');
    const event = click('#other');
    expect(spy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  it('finds the topic inside an open shadow root', () => {
    const widget = setup();
    const host = document.querySelector('#chat');
    const shadow = host.attachShadow({ mode: 'open' });
    shadow.innerHTML = chipMarkup();
    const spy = vi.fn();
    shadow.querySelector('button').addEventListener('click', spy);
    mod.default(widget);

    click('#cta');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('matches by label when the chip id differs', () => {
    const widget = setup({
      chat: '<button type="button" data-testid="widget-pre-conversation-topic" data-conversation-chip-id="other">Book a meeting</button>',
    });
    const spy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', spy);
    mod.default(widget);

    click('#cta');
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('does not press a different topic', () => {
    const widget = setup({
      chat: '<button type="button" data-testid="widget-pre-conversation-topic" data-conversation-chip-id="other">See pricing</button>',
    });
    const spy = vi.fn();
    document.querySelector('[data-testid="widget-pre-conversation-topic"]').addEventListener('click', spy);
    mod.default(widget);

    const event = click('#cta');
    expect(spy).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });
});
