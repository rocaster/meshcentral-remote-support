/* Remote support theme for MeshCentral: layout helpers for the Modern UI.
   Only rearranges what the stock page renders. If a stock function changes in a
   future version, each helper gives up quietly and the stock layout stays. */
(function () {
    'use strict';
    document.addEventListener('DOMContentLoaded', function () { // the menu text below must exist first
    // Follow the language the server rendered the panel in, not the browser's own setting
    var menu = document.getElementById('MainMenuMyAccount');
    var pt = window.rsPt = /minha|conta/i.test(menu ? menu.textContent : '');
    var T = pt ? { companies: 'Empresas', devices: 'Computadores', online: 'Online', offline: 'Offline', empty: 'Empresas sem computadores', found: 'Empresas encontradas', search: 'Buscar computador ou empresa' }
               : { companies: 'Companies', devices: 'Computers', online: 'Online', offline: 'Offline', empty: 'Companies without computers', found: 'Matching companies', search: 'Search computer or company' };

    function $(id) { return document.getElementById(id); }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) { e.className = cls; } if (text != null) { e.textContent = text; } return e; }
    function plain(s) { return String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
    function safely(f) { return function () { try { return f.apply(null, arguments); } catch (ex) { console.log('rs-panel', ex); } }; }

    // Left bar: show the (already translated) menu names next to the icons
    var labelMenu = safely(function () {
        ['Devices', 'Account', 'Events', 'Files', 'Users', 'Server'].forEach(function (n) {
            var item = $('LeftMenuMy' + n), top = $('MainMenuMy' + n);
            if (!item || !top || item.querySelector('.rs-label')) { return; }
            var name = top.textContent.trim();
            item.title = name;
            item.appendChild(el('span', 'rs-label', name));
        });
    });

    // Summary row: counters that also work as filters
    var summary = safely(function () {
        var row = $('rs-summary');
        if (!row) {
            row = el('div'); row.id = 'rs-summary';
            $('p1title').insertAdjacentElement('afterend', row);
            [['companies', null], ['devices', '0'], ['online', '1'], ['offline', '5']].forEach(function (d) {
                var b = el(d[1] == null ? 'div' : 'button', 'rs-num rs-count-' + d[0]);
                b.appendChild(el('strong', '', '0')); b.appendChild(el('span', '', T[d[0]]));
                if (d[1] != null) {
                    b.type = 'button'; b.dataset.filter = d[1];
                    b.addEventListener('click', function () { var s = $('DevFilterSelect'); s.value = d[1]; s.dispatchEvent(new Event('change')); });
                }
                row.appendChild(b);
            });
        }
        var list = window.nodes || [], on = list.filter(function (n) { return n.conn; }).length;
        var values = { companies: Object.keys(window.meshes || {}).length, devices: list.length, online: on, offline: list.length - on };
        for (var k in values) { row.querySelector('.rs-count-' + k + ' strong').textContent = values[k]; }
        row.querySelectorAll('button').forEach(function (b) { b.setAttribute('aria-pressed', b.dataset.filter === $('DevFilterSelect').value); });
    });

    // Companies without computers: compact cards instead of two lines each
    var companyCards = safely(function () {
        var box = $('xdevices'), view = Number($('viewselect').value);
        if (window.sort != 0 || view > 2 || $('DevFilterSelect').value != 0) { return; }
        var query = plain($('SearchInput').value.trim());
        var used = {};
        window.nodes.forEach(function (n) { if (n.v !== false) { used[n.meshid] = 1; } });
        var list = Object.keys(window.meshes).map(function (id) { return window.meshes[id]; }).filter(function (m) {
            return !used[m._id] && (query === '' || plain(m.name).indexOf(query) >= 0);
        }).sort(function (a, b) { return a.name.localeCompare(b.name); });
        if (query !== '' && list.length === 0) { return; }

        box.querySelectorAll('table').forEach(function (t) {
            var head = t.querySelector(':scope > tbody > tr > td.DevSt');
            if (head && head.querySelector('#MxMESH')) { t.remove(); }
        });
        if (list.length === 0) { return; }

        var area = el('section', 'rs-companies');
        area.appendChild(el('h2', '', (query ? T.found : T.empty) + ' (' + list.length + ')'));
        var grid = el('div', 'rs-grid');
        list.forEach(function (m) {
            var card = el('div', 'rs-company'), name = el('button', 'rs-name', m.name);
            name.type = 'button'; name.title = m.name;
            name.addEventListener('click', function () { window.gotoMesh(m._id); });
            var actions = el('span', 'rs-actions');
            actions.innerHTML = window.getMeshActions(m, window.GetMeshRights(m)); // stock markup, no user text
            actions.querySelectorAll('a').forEach(function (a) { // icon buttons, so the company name fits
                var icon = /addAgentToMesh/.test(a.getAttribute('onclick')) ? 'M10 4v12M4 10h12' : /inviteAgentToMesh/.test(a.getAttribute('onclick')) ? 'M3 5h14v10H3zM3 6l7 5 7-5' : null;
                if (!icon) { return; }
                a.title = a.textContent; a.setAttribute('aria-label', a.textContent); a.classList.add('rs-icon');
                a.innerHTML = '<svg viewBox="0 0 20 20" aria-hidden="true"><path d="' + icon + '"/></svg>';
            });
            card.appendChild(name); card.appendChild(actions); grid.appendChild(card);
        });
        area.appendChild(grid);
        var last = box.lastElementChild ? box.lastElementChild.previousElementSibling : null; // stock "Add Device Group" row
        box.insertBefore(area, last);
        if (query && Object.keys(used).length === 0) { // only companies matched: drop the "no devices" text
            Array.prototype.slice.call(box.children).forEach(function (c) { if (c !== area && c.querySelector('a[onclick*="clearDeviceSearch"]')) { c.remove(); } });
        }
    });

    safely(function () {
        labelMenu();
        if ($('SearchInput')) { $('SearchInput').placeholder = T.search; }
        var stock = window.updateDevices;
        if (typeof stock !== 'function') { return; }
        window.updateDevices = function () {
            var r = stock.apply(this, arguments);
            if (window.xxcurrentView == 1 && window.nodes) { summary(); companyCards(); }
            return r;
        };
    })();
    });
})();
