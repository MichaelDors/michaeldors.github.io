const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const lifecycle = require('../countdown-lifecycle.js');
const base = 'https://michaeldors.com/mcacountdown/betatimer.html';
const legacy = { url: base + '?date=2099-01-01&title=Test', title: 'Test' };
const pin = (id, title = 'Test') => ({ url: base + '?id=' + id, title });
function storage() {
    const items = new Map();
    return { getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key) };
}
test('draft persists in tab storage and is removed only after successful promotion', () => {
    const store = storage(), token = lifecycle.makeToken(), data = '?date=2099-01-01&title=My%20draft';
    assert.equal(lifecycle.readDraft(token, store), null);
    assert.equal(lifecycle.writeDraft(token, data, store), true);
    assert.deepEqual(lifecycle.readDraft(token, store), { data });
    assert.equal(lifecycle.readDraft(token, storage()), null);
    lifecycle.clearDraft(token, store);
    assert.equal(lifecycle.readDraft(token, store), null);
});
test('auth destinations preserve the draft token through the existing dashboard callback', () => {
    const token = lifecycle.makeToken();
    const params = new URLSearchParams({ draft: token });
    assert.equal(lifecycle.authDestination(params, true), 'countdowndashboard.html?draft=' + token);
    assert.equal(lifecycle.authDestination(params), 'betatimer.html?draft=' + token);
    assert.equal(lifecycle.authDestination(new URLSearchParams({ id: 'saved', draft: token })), 'betatimer.html?id=saved');
    assert.equal(lifecycle.authDestination(new URLSearchParams({ resume: token }), true), 'countdowndashboard.html?resume=' + token);
    assert.equal(lifecycle.authDestination(new URLSearchParams('draft=javascript:alert(1)')), 'countdowndashboard.html');
});
test('pin identity is independent of title and normalizes the saved URL route', () => {
    const transformed = { url: base.replace('.html', '') + '?id=a&cardmode=true', title: 'Renamed' };
    assert.equal(lifecycle.pinKey(pin('a'), base), lifecycle.pinKey(transformed, base));
    assert.notEqual(lifecycle.pinKey(pin('a'), base), lifecycle.pinKey(pin('b'), base));
    assert.notEqual(lifecycle.pinKey(pin('a'), base), lifecycle.pinKey(legacy, base));
    assert.equal(lifecycle.mergePins([pin('a'), legacy], [transformed, pin('b')], new Set(), base).length, 3);
});
test('unpin tombstones prevent old duplicates and explicitly re-pinning clears tombstones', () => {
    const deleted = new Set();
    let links = lifecycle.togglePin([pin('a'), pin('b'), legacy], pin('a', 'Renamed'), deleted, base);
    assert.deepEqual(links, [pin('b'), legacy]);
    links = lifecycle.mergePins(links, [pin('a')], deleted, base);
    assert.deepEqual(links, [pin('b'), legacy]);
    links = lifecycle.togglePin(links, pin('a', 'Renamed'), deleted, base);
    assert.equal(links.length, 3);
    assert.equal(deleted.has('id:a'), false);
    assert.equal(lifecycle.mergePins(links, [pin('a')], deleted, base).length, 3);
});
test('old URL+title deletion keys and legacy bookmarks remain compatible', () => {
    const deleted = new Set([lifecycle.oldPinKey(legacy)]);
    assert.deepEqual(lifecycle.mergePins([], [legacy], deleted, base), []);
    assert.deepEqual(lifecycle.togglePin([], legacy, deleted, base), [legacy]);
    assert.deepEqual(lifecycle.mergePins([], [legacy], deleted, base), [legacy]);
});
const source = fs.readFileSync(path.join(__dirname, '../betaapp.js'), 'utf8');
const renderer = source.slice(source.indexOf('function encodeEndingSound('), source.indexOf('function generateShortId()'));
const saver = source.slice(source.indexOf('async function syncCountdownToDatabase('), source.indexOf('function parameter(name)', source.indexOf('async function syncCountdownToDatabase(')));
function rendererContext(origin, user, card = false) {
    const writes = [], drafts = [], elements = {};
    const url = new URL(base + '?date=2099-01-01&title=Test');
    const el = id => elements[id] ||= { value: '', style: { display: 'none', getPropertyValue: () => 'Fredoka One' }, setAttribute() {} };
    el('countdowntitle').value = 'Test';
    el('.datepicker').value = '2099-01-01T00:00';
    const window = { CountdownDataSourceOrigin: origin, CountdownDataSource: url.search, MinutehandSessionUser: user, userEditorStatus: !!user };
    const ctx = vm.createContext({
        window, location: url, document: { getElementById: el, querySelector: el },
        lifecycle, lifecycleReady: true, viewerPreviewActive: false, countdownIsCard: card,
        lastSerializedConfig: null, legacyEditRequested: false,
        MinutehandColors: { refresh() {}, values: () => ['ff9900'] },
        bgstring: 'none', confettiType: '1', progressbarposition: 'null', schedule_isInitialized: false,
        getParameterFromSource: name => new URLSearchParams(window.CountdownDataSource).get(name),
        parameter: name => url.searchParams.get(name), btoa, encodeURIComponent,
        updateColorAnimations() {}, updateSaveButtonText() {}, updatePreviewIframe() {},
        refreshSharingUI() {}, updateTitlePosition() {}, persistDraft(value) { drafts.push(value); },
        syncCountdownToDatabase(value) { writes.push(value); }, countDownDate: null,
    });
    window.getComputedStyle = () => ({ fontSize: '40px' });
    vm.runInContext(renderer, ctx);
    return { ctx, window, writes, drafts, el, run: () => ctx.SetCountDowngeneral() };
}
test('legacy initialization and unchanged Options do not create a countdown; first edit forks', () => {
    const r = rendererContext('legacy', { id: 'owner' });
    r.run(); r.run();
    assert.equal(r.window.CountdownDataSourceOrigin, 'legacy');
    assert.equal(r.writes.length, 0);
    r.el('countdowntitle').value = 'Changed';
    r.ctx.legacyEditRequested = true;
    r.run();
    assert.equal(r.window.CountdownDataSourceOrigin, 'draft');
    assert.equal(r.writes.length, 1);
    assert.match(r.drafts[0], /title=Changed/);
});
test('guest drafts persist without writes; new authenticated drafts save once', () => {
    const guest = rendererContext('draft', null);
    guest.run(); guest.el('countdowntitle').value = 'Draft'; guest.run();
    assert.equal(guest.writes.length, 0); assert.match(guest.drafts.at(-1), /title=Draft/);
    const owner = rendererContext('draft', { id: 'owner' });
    owner.run(); owner.run();
    assert.equal(owner.writes.length, 1);
});
test('saved countdown initialization and card preview do not write; editor edits do', () => {
    const owner = rendererContext('db', { id: 'owner' });
    owner.run(); owner.run();
    assert.equal(owner.writes.length, 0);
    owner.el('countdowntitle').value = 'Edited'; owner.run();
    assert.equal(owner.writes.length, 1);
    const viewer = rendererContext('db', null);
    viewer.run(); viewer.el('countdowntitle').value = 'Edited'; viewer.run();
    assert.equal(viewer.writes.length, 0);
    const card = rendererContext('db', { id: 'owner' }, true);
    card.run(); card.el('countdowntitle').value = 'Edited'; card.run();
    assert.equal(card.writes.length, 0);
});
function saveContext({ fail = false, conflict = false, origin = 'draft', editor = true } = {}) {
    const user = { id: 'owner' }, writes = [], redirects = [], drafts = [], events = [];
    const window = { CountdownDataSourceOrigin: origin, MinutehandSessionUser: user, userEditorStatus: editor, MinutehandDraftToken: 'draft-123456789', CountdownDataID: origin === 'db' ? 'saved' : null, CountdownUserData: { countdown: { creator: user.id } }, CountdownRevision: 0 };
    window.supabaseClient = {
        auth: { getSession: async () => ({ data: { session: { user } } }) },
        from() {
            const q = { insert(payload) { writes.push({ action: 'insert', payload }); return q; }, update(payload) { writes.push({ action: 'update', payload }); return q; }, select() { return q; }, eq() { return q; }, single() { return Promise.resolve(fail ? { error: new Error('offline') } : { data: { id: 'newid', revision: 0 }, error: null }); }, maybeSingle() { return Promise.resolve({ data: conflict ? null : { id: 'saved', revision: 1 }, error: null }); } };
            return q;
        }
    };
    const ctx = vm.createContext({
        window, lifecycle: { clearDraft: token => drafts.push(token), savedURL: id => lifecycle.savedURL(id, base) },
        document: { getElementById: () => ({}), dispatchEvent: event => events.push(event) },
        history: { replaceState: (_s, _t, url) => redirects.push(url) },
        CustomEvent: function (type, options) { this.type = type; this.detail = options.detail; },
        console: { log() {}, error() {} }, setTimeout, clearTimeout, Date,
        showToast() {}, refreshSharingUI() {}, updateGearIconForUser() {}, updateSaveButtonText() {},
        generateShortId: () => 'newid', databaseSyncInFlight: false, isInCooldown: false,
        lastDatabaseSync: 0, DATABASE_SYNC_COOLDOWN: 0, pendingDatabaseSync: null, databaseSyncTimeout: null,
        countdownIsCard: false, saveState: 'idle'
    });
    vm.runInContext(saver, ctx);
    return { window, ctx, writes, redirects, drafts, events };
}
test('confirmed first save immediately promotes URL to ID and clears the draft', async () => {
    const s = saveContext();
    await s.ctx.syncCountdownToDatabase('?date=2099-01-01&title=Test');
    assert.equal(s.window.CountdownDataID, 'newid');
    assert.equal(s.window.CountdownDataSourceOrigin, 'db');
    assert.equal(s.redirects[0], base + '?id=newid');
    assert.deepEqual(s.drafts, ['draft-123456789']);
    assert.equal(s.ctx.saveState, 'idle');
    assert.equal(s.writes[0].action, 'insert');
    await s.ctx.syncCountdownToDatabase('?date=2099-01-01&title=Updated');
    assert.equal(s.writes[1].action, 'update');
});
test('failed creation keeps the draft and does not expose a saved ID', async () => {
    const s = saveContext({ fail: true });
    await s.ctx.syncCountdownToDatabase('?date=2099-01-01');
    assert.equal(s.window.CountdownDataID, null);
    assert.equal(s.window.CountdownDataSourceOrigin, 'draft');
    assert.equal(s.drafts.length, 0); assert.equal(s.redirects.length, 0);
    assert.equal(s.ctx.saveState, 'error');
});
test('saved viewer cannot write and an optimistic revision conflict is retained', async () => {
    const v = saveContext({ origin: 'db', editor: false });
    await v.ctx.syncCountdownToDatabase('?date=2099-01-01');
    assert.equal(v.writes.length, 0);
    const c = saveContext({ origin: 'db', conflict: true });
    await c.ctx.syncCountdownToDatabase('?date=2099-01-01');
    assert.equal(c.ctx.saveState, 'conflict');
    assert.equal(c.window.CountdownSaveConflict, true);
    assert.equal(c.redirects.length, 0);
});

test('schedule edits serialize their working collection without replacing the saved URL', () => {
    const owner = rendererContext('db', { id: 'owner' });
    owner.window.CountdownDataSource = '?date=9999-12-30T00:00&schedule=old';
    owner.ctx.schedule_isInitialized = true;
    owner.ctx.schedule_encodeSchedule = () => 'old';
    owner.run();
    owner.ctx.schedule_encodeSchedule = () => 'new';
    owner.run();
    assert.match(owner.writes[0], /schedule=new/);
    const scheduleUpdate = source.slice(source.indexOf('function schedule_updateURL()'), source.indexOf('function schedule_resettimeinputs()'));
    let saved = false;
    const context = vm.createContext({ schedule_isInitialized: false, legacyEditRequested: false, SetCountDowngeneral() { saved = true; } });
    vm.runInContext(scheduleUpdate, context);
    context.schedule_updateURL();
    assert.equal(saved, true);
});
