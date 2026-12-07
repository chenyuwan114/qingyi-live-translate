const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'content.js'), 'utf8');
const engine = fs.readFileSync(path.join(__dirname, '..', 'translation-engine.js'), 'utf8');

function lessonPageData(captions) {
  return {props: {pageProps: {trpcState: {json: {queries: [{state: {data: {captions}}}]}}}}};
}

function page(api, {pageData = lessonPageData([
  {startInSeconds: 41, endInSeconds: 44, text: "has three main benefits that you'll start to see right away. https://cdn.example/sprites/lesson.JPG#XYWH=2240,0,320,180"}
])} = {}) {
  const nodes = new Map();
  const element = id => nodes.get(id) || nodes.set(id, {textContent: '', style: {display: 'none'}, onclick: null,
    addEventListener() {}, setPointerCapture() {}, hasPointerCapture: () => false, releasePointerCapture() {}}).get(id);
  const root = {innerHTML: '', getElementById: element, querySelector: selector => element(selector === '.head' ? 'head' : 'close')};
  const host = {isConnected: false, style: {setProperty() {}}, attachShadow: () => root,
    setAttribute() {}, matches: () => false, showPopover() {}, getBoundingClientRect: () => ({left: 0, top: 0, width: 240, height: 100}),
    remove() { this.isConnected = false; }};
  const video = {currentTime: 42, currentSrc: 'https://video.deeplearning.ai/test.m3u8', paused: false, textTracks: []};
  let currentPageData = pageData;
  const translatedInputs = [];
  const intervals = new Map();
  let nextIntervalId = 0;
  const document = {
    createElement: () => host,
    body: {append: () => { host.isConnected = true; }},
    documentElement: {append: () => { host.isConnected = true; }},
    addEventListener() {},
    querySelector: selector => selector === '.lesson-video-player video' ? video : selector === 'script#__NEXT_DATA__' ? {textContent: JSON.stringify(currentPageData || {})} : null,
    querySelectorAll: selector => selector === 'video' ? [video] : []
  };
  let receive;
  const trackedApi = {
    availability: api.availability,
    create: async options => {
      const instance = await api.create(options);
      const translate = instance.translate.bind(instance);
      instance.translate = text => { translatedInputs.push(text); return translate(text); };
      return instance;
    }
  };
  const window = {innerWidth: 1280, innerHeight: 720}; window.top = window;
  const context = vm.createContext({window, document, location: {hostname: 'learn.deeplearning.ai'},
    chrome: {runtime: {onMessage: {addListener: handler => { receive = handler; }}, sendMessage: async () => ({mode: null})}},
    Translator: trackedApi,
    setInterval: fn => { const id = ++nextIntervalId; intervals.set(id, fn); return id; },
    clearInterval: id => intervals.delete(id),
    setTimeout, clearTimeout, requestAnimationFrame: fn => setTimeout(fn, 0), AbortController, console});
  vm.runInContext(engine, context);
  vm.runInContext(source, context);
  return {
    receive, element, video, translatedInputs,
    setPageData: data => { currentPageData = data; },
    pulse: () => [...intervals.values()].forEach(fn => fn()),
    stop: () => receive({type: 'STOP'})
  };
}
const tick = ms => new Promise(resolve => setTimeout(resolve, ms));

test('DeepLearning captions reach a visible Chinese translation', async () => {
  const view = page({availability: async () => 'available', create: async () => ({translate: async () => '你很快就会看到三个主要好处。', destroy() {}})});
  view.receive({type: 'START', mode: 'subtitle'});
  await tick(10);
  view.pulse();
  await tick(10);
  assert.equal(view.element('zh').textContent, '你很快就会看到三个主要好处。');
  assert.deepEqual(view.translatedInputs, ["has three main benefits that you'll start to see right away."]);
  view.stop();
});
test('missing language pack stays visible and offers a download button', async () => {
  const view = page({availability: async () => 'downloadable', create: async () => { throw new Error('must not download automatically'); }});
  view.receive({type: 'START', mode: 'subtitle'});
  await tick(10);
  view.pulse();
  await tick(10);
  assert.equal(view.element('zh').textContent, '等待英中语言包');
  assert.equal(view.element('prepare').style.display, 'inline-block');
  assert.match(view.element('status').textContent, /下载/);
  view.stop();
});

test('metadata thumbnail tracks are ignored and sprite URLs are stripped before translation', async () => {
  const view = page({availability: async () => 'available', create: async () => ({translate: async text => `译文：${text}`, destroy() {}})}, {pageData: null});
  view.video.textTracks = [
    {kind: 'metadata', mode: 'showing', language: '', activeCues: [{text: 'https://cdn.example/thumbs/scene.jpg#xywh=2240,0,320,180'}]},
    {kind: 'subtitles', mode: 'showing', language: 'en', activeCues: [{text: 'The lesson covers conversion rates. https://cdn.example/thumbs/scene.jpg#XYWH=2240,0,320,180'}]}
  ];
  view.receive({type: 'START', mode: 'subtitle'});
  await tick(10);
  view.pulse();
  await tick(10);
  assert.deepEqual(view.translatedInputs, ['The lesson covers conversion rates.']);
  assert.equal(view.element('zh').textContent, '译文：The lesson covers conversion rates.');
  view.stop();
});

test('real URLs in lesson captions are preserved', async () => {
  const view = page({availability: async () => 'available', create: async () => ({translate: async text => `译文：${text}`, destroy() {}})}, {pageData: null});
  view.video.textTracks = [
    {kind: 'captions', mode: 'showing', language: 'en', activeCues: [{text: 'Visit https://course.example/resources/guide.jpg for the chart and https://course.example/metrics for details.'}]}
  ];
  view.receive({type: 'START', mode: 'subtitle'});
  await tick(10);
  view.pulse();
  await tick(10);
  assert.deepEqual(view.translatedInputs, ['Visit https://course.example/resources/guide.jpg for the chart and https://course.example/metrics for details.']);
  view.stop();
});

test('switch, seek, pause and resume continue using current subtitle cues only', async () => {
  const view = page({availability: async () => 'available', create: async () => ({translate: async text => `译文：${text}`, destroy() {}})}, {
    pageData: lessonPageData([
      {startInSeconds: 0, endInSeconds: 5, text: 'First video opening line.'},
      {startInSeconds: 5, endInSeconds: 10, text: 'Line after seeking.'}
    ])
  });
  view.video.currentTime = 1;
  view.receive({type: 'START', mode: 'subtitle'});
  await tick(10);
  const pulseAndWait = async () => { view.pulse(); await tick(10); };
  await pulseAndWait();

  // A paused playhead remains on the same cue and must not cause duplicate work.
  view.video.paused = true;
  await pulseAndWait();

  // Seeking within a video selects the cue at the new timestamp.
  view.video.currentTime = 6;
  await pulseAndWait();

  // Switching the source invalidates the cached course cue list.
  view.video.currentSrc = 'https://video.example/second.mp4';
  view.video.currentTime = 1;
  view.setPageData(lessonPageData([
    {startInSeconds: 0, endInSeconds: 2, text: 'Second video line. https://cdn.example/new.jpg#xywh=160,0,160,90'},
    {startInSeconds: 2, endInSeconds: 5, text: 'Line after resuming.'}
  ]));
  await pulseAndWait();

  // Pause holds the cue; resume advances to the next cue.
  view.video.paused = true;
  await pulseAndWait();
  view.video.paused = false;
  view.video.currentTime = 3;
  await pulseAndWait();

  assert.deepEqual(view.translatedInputs, [
    'First video opening line.',
    'Line after seeking.',
    'Second video line.',
    'Line after resuming.'
  ]);
  view.stop();
});
