(function () {
    const betaAppScriptSrc = "betaapp.js?v=20261220-4";

    if (window._initJsLoaded) {
        console.log("init.js already loaded, exiting immediately");
        return; // this return is valid, because we're inside a function now
    }
    window._initJsLoaded = true;

    if (window._betaAppAppended) {
        console.log("betaapp.js already loaded, exiting immediately");
        return;
    }

    // Additional protection: Check if script already exists in DOM
    const existingScript = document.querySelector('script[src="betaapp.js"]');

    // Also check if the script is already loaded by looking for any script with this src
    const allScripts = document.querySelectorAll('script[src]');
    let scriptAlreadyLoaded = false;

    for (let script of allScripts) {
        if (script.src && script.src.includes('betaapp.js')) {
            scriptAlreadyLoaded = true;
            break;
        }
    }

    // URL-based cards can initialize directly from their query string. Saved
    // countdown cards carry an id and must continue through the database/cache
    // loader below before betaapp.js starts.
    if (parameter('cardmode') && !parameter('id') && !existingScript && !scriptAlreadyLoaded && !window._betaAppAppended) {
        window.CountdownDataSource = window.location.search;
        window.CountdownDataSourceOrigin = "preview";
        window._obtainedData = true;
        window._initJsLoaded = true;
        const script = document.createElement("script");
        script.src = betaAppScriptSrc;
        script.onload = function () {
            // Dispatch the event after betaapp.js has loaded and set up its event listener
            document.dispatchEvent(new Event("data-ready"));
        };
        document.body.appendChild(script);
        window._betaAppAppended = true; // Mark as appended
        console.log('betaapp.js script appended on card');
        return;
    }


    // Saved countdowns must be authorized on every visit. Never render an old
    // payload after access has been revoked or visibility has changed.
    try { localStorage.removeItem('countdown_cache'); } catch {}
    function unavailable() {
        // A running timer owns intervals and media. Navigation tears those down
        // before showing the unavailable state after sign-out or revocation.
        if (window._betaAppAppended) {
            location.replace('countdown-unavailable.html?id=' + encodeURIComponent(window.CountdownDataID || ''));
            return;
        }
        window.CountdownDataSource = '';
        window.CountdownUserData = null;
        window.userEditorStatus = false;
        const panel = document.createElement('main');
        panel.className = 'countdown-unavailable';
        panel.setAttribute('role', 'alert');
        const heading = document.createElement('h1'); heading.textContent = 'Countdown unavailable';
        const message = document.createElement('p');
        message.textContent = 'This countdown may be private, removed, or temporarily offline. Sign in with an invited account or try again.';
        const signIn = document.createElement('a'); signIn.href = 'auth?id=' + encodeURIComponent(window.CountdownDataID || ''); signIn.textContent = 'Sign in';
        const retry = document.createElement('button'); retry.textContent = 'Try again'; retry.onclick = () => location.reload();
        const dashboard = document.createElement('a'); dashboard.href = 'countdowndashboard.html'; dashboard.textContent = 'Back to dashboard';
        panel.append(heading, message, signIn, retry, dashboard);
        document.body.replaceChildren(panel);
    }
    window.MinutehandAccessUnavailable = unavailable;

    async function getCountdownData(id) {
        window.CountdownDataID = id;
        // Reset gear icon update flag when countdown ID changes
        window.gearIconUpdated = false;
        try {
            const { data, error } = await window.supabaseClient
                .from('countdown')
                .select('data, revision')
                .eq('id', id)
                .single();

            if (error) {
                console.error('Error fetching countdown data:', error);
                return null;
            }

            if (data && data.data) {
                window.CountdownRevision = data.revision;
                // Strip surrounding quotes if present
                let queryString = data.data;
                if (queryString.startsWith('"') && queryString.endsWith('"')) {
                    queryString = queryString.slice(1, -1);
                }
                return queryString;
            } else {
                console.warn('No data found for ID:', id);
                return null;
            }
        } catch (error) {
            console.error('Error in getCountdownData:', error);
            return null;
        }
    }

    // New function to fetch all user-related data in one consolidated request
    async function getUserRelatedData(id) {
        try {
            // Fetch countdown data including creator, created_at, clonedfrom, and collaborator_ids
            const { data: countdownData, error: countdownError } = await window.supabaseClient
                .from('countdown')
                .select('creator, created_at, clonedfrom, collaborator_ids, visibility, revision')
                .eq('id', id)
                .maybeSingle();

            if (countdownError || !countdownData || !countdownData.creator) {
                console.warn('No countdown data or creator found for ID:', id);
                return null;
            }

            // Fetch creator's profile data from public_profiles table
            const { data: userData, error: userError } = await window.supabaseClient
                .from('public_profiles')
                .select('name, avatar_url, official')
                .eq('id', countdownData.creator)
                .maybeSingle();

            if (userError) {
                console.warn('Error fetching user profile data:', userError);
                // Return countdown data even if user profile fetch fails
                return {
                    countdown: countdownData,
                    user: null
                };
            }

            return {
                countdown: countdownData,
                user: userData
            };
        } catch (error) {
            console.error('Error in getUserRelatedData:', error);
            return null;
        }
    }

    window._obtainedData = window._obtainedData || false;
    window._betaAppAppended = window._betaAppAppended || false;

    // Test the function (only run once)
    (async function GetDataSource() {
        if (!window._obtainedData && !window._betaAppAppended) {
            const params = new URLSearchParams(location.search);
            const lifecycle = window.MinutehandLifecycle;
            // Resolve a personal shortcut before classifying a bare creation URL.
            if (!params.has('id') && !params.has('draft') && !params.has('date') && !params.has('schedule') && location.hash) {
                const hash = location.hash.slice(1);
                try {
                    const name = decodeURIComponent(hash).trim().toLowerCase();
                    const links = lifecycle.readArray(localStorage, 'dashboardsaved');
                    const match = links.find(link => {
                        try {
                            const url = new URL(link.url, location.href);
                            return (url.searchParams.get('title') || link.title || '').trim().toLowerCase() === name;
                        } catch { return false; }
                    });
                    if (match) { location.replace(match.url); return; }
                } catch {}
            }
            if (params.has('id')) {
                const countdownId = params.get('id');
                window.CountdownDataID = countdownId;
                if (!countdownId) { unavailable(); return; }
                const sourceCountdowndata = await getCountdownData(countdownId);
                if (!sourceCountdowndata) { unavailable(); return; }
                window.CountdownDataSource = sourceCountdowndata;
                window.CountdownDataSourceOrigin = "db";
                const userRelatedData = await getUserRelatedData(countdownId);
                if (userRelatedData) window.CountdownUserData = userRelatedData;
            } else if (params.has('resume') && lifecycle.draftToken(params.get('resume'))) {
                // Return from account sign-in to an unmodified legacy bookmark.
                const token = params.get('resume');
                const record = lifecycle.readDraft(token);
                if (record) {
                    lifecycle.clearDraft(token);
                    location.replace(location.pathname + record.data);
                    return;
                }
                location.replace('countdowndashboard.html');
                return;
            } else if (params.has('date') || params.has('schedule')) {
                window.CountdownDataSource = location.search;
                window.CountdownDataSourceOrigin = "legacy";
                window.MinutehandLegacyURL = location.href;
            } else {
                window.CountdownDataSourceOrigin = "draft";
                const token = params.get('draft');
                const record = lifecycle.readDraft(token);
                if (params.has('draft') && !record) {
                    const panel = document.createElement('main');
                    panel.className = 'countdown-unavailable';
                    const title = document.createElement('h1'); title.textContent = 'Draft unavailable';
                    const note = document.createElement('p'); note.textContent = 'Drafts are kept in the browser tab where you created them. This link is not shareable.';
                    const create = document.createElement('a'); create.href = 'betatimer.html?createnew=1'; create.textContent = 'Create a countdown';
                    const dashboard = document.createElement('a'); dashboard.href = 'countdowndashboard.html'; dashboard.textContent = 'Back to dashboard';
                    panel.append(title, note, create, dashboard); document.body.replaceChildren(panel);
                    return;
                }
                window.MinutehandDraftToken = record ? token : lifecycle.makeToken();
                window.MinutehandCreationType = params.get('create') === 'schedule' ? 'schedule' : 'countdown';
                window.CountdownDataSource = record?.data || location.search;
                if (!record && window.MinutehandCreationType === 'schedule') {
                    const emptySchedule = btoa(JSON.stringify({ schedule_events: [], schedule_exceptions: {} }));
                    window.CountdownDataSource = '?date=9999-12-30T00:00&title=My%20Schedule&progressposition=bar&schedule=' + emptySchedule;
                }
                if (record && new URLSearchParams(record.data).get('schedule') && new URLSearchParams(record.data).get('schedule') !== 'null') {
                    window.MinutehandCreationType = 'schedule';
                }
            }
            window._obtainedData = true;
            if (!params.has('cardmode')) {
                try {
                    const { data } = await window.supabaseClient.auth.getSession();
                    window.MinutehandSessionUser = data?.session?.user || null;
                    if (window.MinutehandSessionUser && !params.has('id') && !params.has('date') && !params.has('schedule') &&
                        !params.has('draft') && !params.has('createnew') && !params.has('create') &&
                        lifecycle.readArray(localStorage, 'dashboardsaved').length) {
                        location.replace('countdowndashboard.html'); return;
                    }
                } catch { window.MinutehandSessionUser = null; }
            }

            if (window._obtainedData && !window._betaAppAppended) {
                // Additional protection: Check if script already exists in DOM
                const existingScript = document.querySelector('script[src="betaapp.js"]');

                // Also check if the script is already loaded by looking for any script with this src
                const allScripts = document.querySelectorAll('script[src]');
                let scriptAlreadyLoaded = false;

                for (let script of allScripts) {
                    if (script.src && script.src.includes('betaapp.js')) {
                        scriptAlreadyLoaded = true;
                        break;
                    }
                }

                if (!existingScript && !scriptAlreadyLoaded) {
                    const script = document.createElement("script");
                    script.src = betaAppScriptSrc;
                    script.onload = function () {
                        // Dispatch the event after betaapp.js has loaded and set up its event listener
                        document.dispatchEvent(new Event("data-ready"));
                    };
                    document.body.appendChild(script);
                    window._betaAppAppended = true; // Mark as appended
                    console.log('betaapp.js script appended successfully');
                    return;
                } else {
                    // Script already exists or is loaded, just dispatch the event
                    console.log('betaapp.js script already exists, skipping append');
                    document.dispatchEvent(new Event("data-ready"));
                    window._betaAppAppended = true;
                    return;
                }
            }
        }
    })();
})();

function parameter(name) { //returns the value of the parameter it's sent
    var query = window.location.search.substring(1);
    var parameters = query.split('&');
    for (var i = 0; i < parameters.length; i++) {
        var separator = parameters[i].indexOf('=');
        if ((separator < 0 ? parameters[i] : parameters[i].slice(0, separator)) === name) {
            return separator < 0 ? '' : parameters[i].slice(separator + 1);
        }
    }
    return null;
}

function initforlocaluse() {

}
