/* Countdown identity is separate from configuration and from dashboard pins. */
(function (root) {
    'use strict';
    const draftPrefix = 'minutehand:draft:';
    const draftToken = value => /^[a-zA-Z0-9-]{12,80}$/.test(value || '');
    const makeToken = () => root.crypto?.randomUUID?.() || Date.now().toString(36) + '-' + Math.random().toString(36).slice(2);
    function readDraft(token, storage = root.sessionStorage) {
        if (!draftToken(token)) return null;
        try {
            const record = JSON.parse(storage.getItem(draftPrefix + token));
            return record && typeof record.data === 'string' && record.data.startsWith('?') ? record : null;
        } catch { return null; }
    }
    function writeDraft(token, data, storage = root.sessionStorage) {
        if (!draftToken(token)) return false;
        try { storage.setItem(draftPrefix + token, JSON.stringify({ data })); return true; }
        catch { return false; }
    }
    function clearDraft(token, storage = root.sessionStorage) {
        if (draftToken(token)) try { storage.removeItem(draftPrefix + token); } catch {}
    }
    function savedURL(id, base = root.location.href) {
        return new URL('betatimer.html?id=' + encodeURIComponent(id), base).href;
    }
    function pinKey(link, base = root.location.href) {
        try {
            const url = new URL(link.url, base);
            if (!['http:', 'https:'].includes(url.protocol)) return null;
            const id = url.searchParams.get('id');
            if (id && /\/(?:beta)?timer(?:\.html)?\/?$/i.test(url.pathname)) return 'id:' + id;
            // Ignore internal presentation flags, but preserve the original legacy
            // URL (including hash shortcuts) in the actual bookmark.
            url.searchParams.delete('cardmode');
            url.searchParams.sort();
            return 'url:' + url.href;
        } catch { return null; }
    }
    const oldPinKey = link => link.url + '|' + link.title;
    function isDeleted(link, deleted, base) {
        return deleted.has(pinKey(link, base)) || deleted.has(oldPinKey(link));
    }
    function mergePins(local, cloud, deleted = new Set(), base = root.location.href) {
        const merged = new Map();
        for (const link of [...(Array.isArray(local) ? local : []), ...(Array.isArray(cloud) ? cloud : [])]) {
            if (!link || typeof link.url !== 'string') continue;
            const key = pinKey(link, base);
            if (key && !merged.has(key) && !isDeleted(link, deleted, base)) merged.set(key, link);
        }
        return [...merged.values()];
    }
    function togglePin(links, link, deleted, base = root.location.href) {
        const key = pinKey(link, base);
        if (!key) return links;
        const matching = links.filter(item => pinKey(item, base) === key);
        if (matching.length) {
            deleted.add(key);
            matching.forEach(item => deleted.add(oldPinKey(item)));
            return links.filter(item => pinKey(item, base) !== key);
        }
        deleted.delete(key);
        // Legacy deletion keys included the title; remove old tombstones for
        // this exact bookmark when the user explicitly pins it again.
        for (const tombstone of deleted) {
            if (tombstone === oldPinKey(link)) deleted.delete(tombstone);
            else if (tombstone.includes('|') && pinKey({ url: tombstone.slice(0, tombstone.lastIndexOf('|')) }, base) === key) deleted.delete(tombstone);
        }
        return [...links, link];
    }
    const readArray = (storage, key) => {
        try { const parsed = JSON.parse(storage.getItem(key) || '[]'); return Array.isArray(parsed) ? parsed : []; }
        catch { return []; }
    };
    function authDestination(params, callback = false) {
        const id = params.get('id'), profile = params.get('profile'), draft = params.get('draft'), resume = params.get('resume');
        if (id) return (callback ? 'countdowndashboard.html' : 'betatimer.html') + '?id=' + encodeURIComponent(id);
        if (profile) return (callback ? 'countdowndashboard.html?profile=' : 'profile.html?id=') + encodeURIComponent(profile);
        if (draftToken(draft)) return (callback ? 'countdowndashboard.html' : 'betatimer.html') + '?draft=' + encodeURIComponent(draft);
        if (draftToken(resume)) return (callback ? 'countdowndashboard.html' : 'betatimer.html') + '?resume=' + encodeURIComponent(resume);
        return 'countdowndashboard.html';
    }
    const api = { draftToken, makeToken, readDraft, writeDraft, clearDraft, savedURL, pinKey, oldPinKey, isDeleted, mergePins, togglePin, readArray, authDestination };
    if (typeof module === 'object' && module.exports) module.exports = api;
    else root.MinutehandLifecycle = api;
})(typeof window !== 'undefined' ? window : globalThis);
