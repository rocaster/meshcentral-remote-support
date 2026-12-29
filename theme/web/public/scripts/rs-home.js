/* Remote support theme for MeshCentral: home page (Modern UI).
   Uses only data the stock page already receives, plus one read-only event query.
   Loaded after rs-panel.js, which sets window.rsPt. */
(function () {
    'use strict';
    document.addEventListener('DOMContentLoaded', function () {
    var HOME = 7; // panel number not used by the stock page
    var DAYS = 14, DAY = 86400000, EVENT_LIMIT = 2000, TAG = 'rs-home';
    var explicitView = /[?&](viewmode|filter)=/.test(location.search);
    var pt = window.rsPt;
    var log = null, truncated = false, asked = false, stats = null, warnings = [], shown = '', timer = null, expanded = false;

    var T = pt ? {
        home: 'Início', sub: 'Visão geral das empresas, dos computadores e do servidor',
        served: 'Empresas com computador', of: 'de', devices: 'Computadores', online: 'Online agora', sessions: 'Acessos remotos em 7 dias',
        recs: 'Recomendações', sev: ['Alta', 'Média', 'Dica'], more: 'Ver todas', less: 'Ver menos', fine: 'Tudo certo por aqui', fineText: 'Nenhuma recomendação no momento.',
        server: 'Servidor', memory: 'Memória em uso', load: 'Carga da CPU (média de 1 min)', users: 'Contas', connected: 'Agentes conectados', openServer: 'Abrir Meu Servidor',
        activity: 'Atividade por dia', logins: 'Entradas no painel', remote: 'Acessos remotos', noActivity: 'Nenhuma atividade registrada no período.', day: 'Dia',
        systems: 'Computadores por sistema', top: 'Empresas com mais computadores', name: 'Nome', amount: 'Computadores', other: 'Outros', unknown: 'Não informado',
        noDevices: 'Os gráficos de sistemas e de empresas aparecem aqui quando o primeiro computador for instalado.', loading: 'Carregando…'
    } : {
        home: 'Home', sub: 'Overview of companies, computers and server',
        served: 'Companies with computers', of: 'of', devices: 'Computers', online: 'Online now', sessions: 'Remote sessions in 7 days',
        recs: 'Recommendations', sev: ['High', 'Medium', 'Tip'], more: 'Show all', less: 'Show less', fine: 'All good here', fineText: 'No recommendations right now.',
        server: 'Server', memory: 'Memory in use', load: 'CPU load (1 min average)', users: 'Accounts', connected: 'Connected agents', openServer: 'Open My Server',
        activity: 'Activity per day', logins: 'Panel logins', remote: 'Remote sessions', noActivity: 'No activity recorded in this period.', day: 'Day',
        systems: 'Computers by system', top: 'Companies with most computers', name: 'Name', amount: 'Computers', other: 'Other', unknown: 'Unknown',
        noDevices: 'The system and company charts show up here once the first computer is installed.', loading: 'Loading…'
    };

    function $(id) { return document.getElementById(id); }
    function el(tag, cls, text) { var e = document.createElement(tag); if (cls) { e.className = cls; } if (text != null) { e.textContent = text; } return e; }
    function add(parent) { for (var i = 1; i < arguments.length; i++) { if (arguments[i]) { parent.appendChild(arguments[i]); } } return parent; }
    function safely(f) { return function () { try { return f.apply(null, arguments); } catch (ex) { console.log('rs-home', ex); } }; }
    function num(n) { return Number(n).toLocaleString(pt ? 'pt-BR' : 'en-US'); }
    function gb(n) { return (n / 1073741824).toLocaleString(pt ? 'pt-BR' : 'en-US', { maximumFractionDigits: 1 }) + ' GB'; }
    function plural(n, one, many) { return num(n) + ' ' + (n === 1 ? one : many); }
    function dayStart(t) { var d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
    function isAdmin() { return window.userinfo && window.userinfo.siteadmin === 0xFFFFFFFF; }

    /* ---------- Data ---------- */
    function osOf(n) {
        var d = String(n.osdesc || '');
        if (d === '') { return T.unknown; }
        var m = /Windows Server(?: (\d{4}))?|Windows (11|10|8\.1|8|7)\b/i.exec(d);
        if (m) { return /server/i.test(m[0]) ? 'Windows Server' + (m[1] ? ' ' + m[1] : '') : 'Windows ' + m[2]; }
        if (/windows/i.test(d)) { return 'Windows'; }
        if (/mac ?os|darwin/i.test(d)) { return 'macOS'; }
        if (/android/i.test(d)) { return 'Android'; }
        if (/linux|ubuntu|debian|centos|fedora|red hat|rocky|alma|suse|mint|arch/i.test(d)) { return 'Linux'; }
        return T.other;
    }
    function ranked(counts, max) {
        var list = Object.keys(counts).map(function (k) { return { name: k, n: counts[k] }; }).sort(function (a, b) { return b.n - a.n || a.name.localeCompare(b.name); });
        if (list.length > max) {
            var rest = list.slice(max - 1).reduce(function (s, x) { return s + x.n; }, 0);
            list = list.slice(0, max - 1); list.push({ name: T.other, n: rest, rest: true });
        }
        return list;
    }
    function hasTwoFactor(u) { return (u.otpsecret > 0) || (u.otphkeys > 0) || (u.otpekey > 0) || (u.otpduo > 0) || (u.otpdev > 0); }
    function isSession(e) { return e.action === 'relaylog' && e.msgid !== 162 && /^Started/.test(e.msg || ''); }
    function timeOf(e) { return e.time ? new Date(e.time).getTime() : Date.now(); }

    function recommendations(m) {
        var out = [], me = window.userinfo, nodes = window.nodes || [], now = Date.now();
        function rec(level, title, text, action, label) { out.push({ level: level, title: title, text: text, action: action, label: label }); }
        function count(f) { return nodes.filter(f).length; }

        if (isAdmin() && /^\d+(\.\d+){3}$/.test(location.hostname)) {
            rec(0, pt ? 'O painel está sendo acessado por IP' : 'The panel is opened by IP address',
                pt ? 'O agente grava o endereço do servidor. Se o IP mudar, os computadores perdem a conexão. Defina um domínio ou IP fixo antes de instalar nos clientes.'
                   : 'Agents store the server address. If the IP changes, computers lose their connection. Set up a domain or a fixed IP before installing on clients.');
        }
        if ((window.features & 4096) && me && window.count2factoraAuths() === 0) {
            rec(0, pt ? 'Sua conta está sem verificação em duas etapas' : 'Your account has no two-step verification',
                pt ? 'Quem descobrir sua senha entra no painel e nos computadores dos clientes.' : 'Anyone with your password can reach the panel and every client computer.',
                { go: 2 }, pt ? 'Ativar' : 'Turn on');
        }
        if ((window.features & 4096) && window.users && me) {
            var open = Object.keys(window.users).filter(function (id) { return id !== me._id && !hasTwoFactor(window.users[id]); }).length;
            if (open > 0) {
                rec(0, plural(open, pt ? 'conta da equipe está sem verificação em duas etapas' : 'team account has no two-step verification', pt ? 'contas da equipe estão sem verificação em duas etapas' : 'team accounts have no two-step verification'),
                    pt ? 'Peça para cada pessoa ativar em Minha conta.' : 'Ask each person to turn it on under My Account.', { go: 4 }, pt ? 'Ver contas' : 'See accounts');
            }
        }
        if (window.serverinfo && window.serverinfo.certExpire) {
            var left = Math.floor((window.serverinfo.certExpire - now) / DAY);
            if (left < 30) {
                rec(left < 10 ? 0 : 1, left < 0 ? (pt ? 'O certificado do servidor venceu' : 'The server certificate has expired') : (pt ? 'O certificado do servidor vence em ' : 'The server certificate expires in ') + plural(left, pt ? 'dia' : 'day', pt ? 'dias' : 'days'),
                    pt ? 'Renove para o navegador e os agentes continuarem confiando no servidor.' : 'Renew it so browsers and agents keep trusting the server.');
            }
        }
        if (m.stats && m.stats.used > 0.9) {
            rec(0, pt ? 'O servidor está quase sem memória' : 'The server is almost out of memory',
                pt ? 'Mais de 90% em uso. O painel pode travar.' : 'More than 90% in use. The panel may freeze.', { go: 6 }, pt ? 'Ver servidor' : 'See server');
        }
        if (warnings.length > 0) {
            rec(1, plural(warnings.length, pt ? 'aviso do servidor' : 'server warning', pt ? 'avisos do servidor' : 'server warnings'),
                pt ? 'O MeshCentral registrou avisos ao iniciar.' : 'MeshCentral reported warnings at startup.', { go: 6 }, pt ? 'Ver avisos' : 'See warnings');
        }
        var failed = (log || []).filter(function (e) { return e.action === 'authfail' && now - timeOf(e) < 7 * DAY; }).length;
        if (failed >= 5) {
            rec(1, plural(failed, '', pt ? 'tentativas de entrada recusadas em 7 dias' : 'refused logins in 7 days'),
                pt ? 'Confira nos eventos se foram pessoas da equipe.' : 'Check the events to see whether it was your team.', { go: 3 }, pt ? 'Ver eventos' : 'See events');
        }
        [['antiVirus', 'wsc:noav', pt ? 'sem antivírus ativo' : 'without active antivirus', 0], ['firewall', 'wsc:nofirewall', pt ? 'com o firewall desligado' : 'with the firewall off', 0], ['autoUpdate', 'wsc:noupdate', pt ? 'sem atualização automática' : 'without automatic updates', 1]].forEach(function (c) {
            var n = count(function (x) { return x.wsc && x.wsc[c[0]] !== 'OK'; });
            if (n > 0) {
                rec(c[3], plural(n, pt ? 'computador' : 'computer', pt ? 'computadores' : 'computers') + ' ' + c[2],
                    pt ? 'Situação informada pela Segurança do Windows.' : 'Reported by Windows Security.', { search: c[1] }, pt ? 'Ver lista' : 'See list');
            }
        });
        var waiting = {};
        nodes.forEach(function (x) { var g = window.meshes[x.meshid]; if (g && /sem\s*grupo|unassigned|no\s*group/i.test(g.name)) { waiting[g.name] = (waiting[g.name] || 0) + 1; } });
        Object.keys(waiting).forEach(function (g) {
            rec(1, plural(waiting[g], pt ? 'computador aguardando empresa' : 'computer waiting for a company', pt ? 'computadores aguardando empresa' : 'computers waiting for a company'),
                (pt ? 'Mova para a empresa certa. Grupo atual: ' : 'Move to the right company. Current group: ') + g, { search: 'g:' + g }, pt ? 'Ver lista' : 'See list');
        });
        var gone = count(function (x) { return !x.conn && x.lastconnect && now - x.lastconnect > 30 * DAY; });
        if (gone > 0) {
            rec(1, plural(gone, pt ? 'computador sem conexão há mais de 30 dias' : 'computer offline for over 30 days', pt ? 'computadores sem conexão há mais de 30 dias' : 'computers offline for over 30 days'),
                pt ? 'Confirme com o cliente se ainda estão em uso.' : 'Check with the client whether they are still in use.', { search: '', filter: '5' }, pt ? 'Ver offline' : 'See offline');
        }
        var tired = count(function (x) { return x.conn && x.lastbootuptime && now - new Date(x.lastbootuptime).getTime() > 30 * DAY; });
        if (tired > 0) {
            rec(2, plural(tired, pt ? 'computador há mais de 30 dias sem reiniciar' : 'computer not restarted for over 30 days', pt ? 'computadores há mais de 30 dias sem reiniciar' : 'computers not restarted for over 30 days'),
                pt ? 'Atualizações pendentes costumam esperar o reinício.' : 'Pending updates usually wait for a restart.', { search: '', filter: '1' }, pt ? 'Ver online' : 'See online');
        }
        if (m.companies > 0 && nodes.length === 0) {
            rec(2, pt ? 'Nenhum computador instalado ainda' : 'No computers installed yet',
                pt ? 'Escolha uma empresa e use o botão + para gerar o instalador do agente.' : 'Pick a company and use the + button to get the agent installer.', { search: '' }, pt ? 'Escolher empresa' : 'Pick a company');
        } else if (m.companies > m.served) {
            rec(2, plural(m.companies - m.served, pt ? 'empresa ainda sem computador' : 'company without computers', pt ? 'empresas ainda sem computador' : 'companies without computers'),
                pt ? 'Elas ficam no fim da lista de dispositivos.' : 'They are at the end of the device list.', { search: '' }, pt ? 'Ver empresas' : 'See companies');
        }
        return out.sort(function (a, b) { return a.level - b.level; });
    }

    function model() {
        var nodes = window.nodes || [], meshes = window.meshes || {}, used = {}, systems = {}, companies = {};
        nodes.forEach(function (n) {
            used[n.meshid] = 1;
            var os = osOf(n), g = meshes[n.meshid] ? meshes[n.meshid].name : T.unknown;
            systems[os] = (systems[os] || 0) + 1; companies[g] = (companies[g] || 0) + 1;
        });
        var m = { companies: Object.keys(meshes).length, served: Object.keys(used).length, devices: nodes.length, online: nodes.filter(function (n) { return n.conn; }).length, systems: ranked(systems, 6), top: ranked(companies, 6), ready: log !== null, week: 0, days: [] };
        if (stats) {
            var free = stats.availablemem || stats.freemem, v = (stats.values || {}).ServerState || {};
            m.stats = { used: Math.round((1 - free / stats.totalmem) * 100) / 100, total: stats.totalmem, load: stats.cpuavg ? Math.round(stats.cpuavg[0] * 10) / 10 : null, users: v.UserAccounts, agents: v.AgentSessions };
        }
        if (log) {
            var today = dayStart(Date.now()), d = new Date(today); d.setDate(d.getDate() - DAYS + 1);
            // When the query was cut, start at the first day known to be complete
            var from = truncated ? log.reduce(function (a, e) { return Math.min(a, timeOf(e)); }, Infinity) : 0, index = {};
            for (; d.getTime() <= today; d.setDate(d.getDate() + 1)) {
                if (d.getTime() < from && d.getTime() !== today) { continue; }
                index[d.getTime()] = m.days.length; m.days.push({ t: d.getTime(), remote: 0, logins: 0 });
            }
            log.forEach(function (e) {
                var kind = isSession(e) ? 'remote' : e.action === 'login' ? 'logins' : null;
                if (!kind) { return; }
                if (kind === 'remote' && Date.now() - timeOf(e) < 7 * DAY) { m.week++; }
                var i = index[dayStart(timeOf(e))];
                if (i != null) { m.days[i][kind]++; }
            });
        }
        m.recs = recommendations(m);
        return m;
    }

    /* ---------- Actions ---------- */
    function act(a) {
        if (a.go) { window.go(a.go); return; }
        window.go(1);
        var filter = $('DevFilterSelect'), search = $('SearchInput');
        search.value = a.search || ''; filter.value = a.filter || '0';
        filter.dispatchEvent(new Event('change')); search.dispatchEvent(new Event('change'));
    }
    function button(cls, text, action) {
        var b = el('button', cls, text); b.type = 'button';
        b.addEventListener('click', function () { act(action); });
        return b;
    }

    /* ---------- Drawing ---------- */
    function meter(part, label) {
        var box = el('div', 'rs-meter'), fill = el('i');
        fill.style.width = Math.max(0, Math.min(100, part * 100)) + '%';
        if (part <= 0) { fill.style.display = 'none'; }
        box.setAttribute('role', 'img'); box.setAttribute('aria-label', label + ': ' + Math.round(part * 100) + '%');
        return add(box, fill);
    }
    function tile(label, value, suffix, part, action) {
        var b = button('rs-tile', null, action), v = el('span', 'rs-value', value);
        if (suffix) { add(v, el('small', '', ' ' + suffix)); }
        add(b, el('span', 'rs-caption', label), v);
        if (part != null) { add(b, meter(part, label)); }
        return b;
    }
    function card(title, cls) { var c = el('section', 'rs-card ' + (cls || '')); return add(c, el('h2', '', title)); }
    function table(caption, head, rows) { // same numbers for screen readers
        var t = el('table', 'visually-hidden'); add(t, el('caption', '', caption));
        var tr = el('tr'); head.forEach(function (h) { add(tr, el('th', '', h)); }); add(t, tr);
        rows.forEach(function (r) { var x = el('tr'); r.forEach(function (c) { add(x, el('td', '', c)); }); add(t, x); });
        return t;
    }
    function bars(title, list, searchPrefix) {
        var c = card(title), max = list.length ? Math.max.apply(null, list.map(function (x) { return x.n; })) : 1, box = el('div', 'rs-bars');
        list.forEach(function (x) {
            var linked = searchPrefix && !x.rest;
            var row = linked ? button('rs-bar', null, { search: searchPrefix + x.name }) : el('div', 'rs-bar');
            var track = el('span', 'rs-track'), fill = el('i'); fill.style.width = (x.n / max * 100) + '%';
            var name = el('span', 'rs-bar-name', x.name); row.title = x.name + ': ' + num(x.n);
            add(box, add(row, name, add(track, fill), el('span', 'rs-bar-n', num(x.n))));
        });
        return add(c, box);
    }
    function niceMax(n) { var s = [2, 4, 6, 8, 10, 20, 30, 40, 50, 60, 80, 100, 200, 300, 400, 500, 600, 800, 1000]; for (var i = 0; i < s.length; i++) { if (s[i] >= n) { return s[i]; } } return Math.ceil(n / 1000) * 1000; }
    function activity(m) {
        var c = card(T.activity, 'rs-activity');
        if (!m.ready) { return add(c, el('p', 'rs-empty', T.loading)); }
        var peak = Math.max.apply(null, m.days.map(function (d) { return d.remote + d.logins; }));
        if (peak <= 0) { return add(c, el('p', 'rs-empty', T.noActivity)); }
        var legend = el('div', 'rs-legend');
        add(legend, add(el('span'), el('i', 'rs-s1'), document.createTextNode(T.remote)), add(el('span'), el('i', 'rs-s2'), document.createTextNode(T.logins)));
        var max = niceMax(peak), plot = el('div', 'rs-columns');
        [1, 0.5, 0].forEach(function (f) { var g = el('span', 'rs-gridline', num(max * f)); g.style.bottom = (f * 100) + '%'; add(plot, g); });
        var fmt = function (t) { return new Date(t).toLocaleDateString(pt ? 'pt-BR' : 'en-US', { day: '2-digit', month: '2-digit' }); };
        m.days.forEach(function (d, i) {
            var col = el('div', 'rs-column'), stack = el('div', 'rs-stack'), tip = el('div', 'rs-tip');
            col.tabIndex = 0; col.setAttribute('role', 'img');
            col.setAttribute('aria-label', fmt(d.t) + ', ' + T.remote + ': ' + d.remote + ', ' + T.logins + ': ' + d.logins);
            [['logins', 'rs-s2'], ['remote', 'rs-s1']].forEach(function (s) { // top to bottom
                if (d[s[0]] > 0) { var seg = el('i', s[1]); seg.style.height = (d[s[0]] / max * 100) + '%'; add(stack, seg); }
            });
            add(tip, el('b', '', fmt(d.t)), el('span', '', T.remote + ': ' + num(d.remote)), el('span', '', T.logins + ': ' + num(d.logins)));
            if (i > m.days.length / 2) { tip.classList.add('rs-left'); }
            add(plot, add(col, stack, tip, el('span', 'rs-day', (m.days.length - 1 - i) % 2 === 0 ? fmt(d.t) : '')));
        });
        return add(c, legend, plot, table(T.activity, [T.day, T.remote, T.logins], m.days.map(function (d) { return [fmt(d.t), d.remote, d.logins]; })));
    }
    function advisor(m) {
        var c = card(T.recs, 'rs-recs'), head = c.firstChild;
        var totals = [0, 0, 0]; m.recs.forEach(function (r) { totals[r.level]++; });
        if (m.recs.length === 0) { return add(c, add(el('div', 'rs-ok'), el('strong', '', T.fine), el('span', '', T.fineText))); }
        var sum = el('span', 'rs-totals');
        totals.forEach(function (n, i) { if (n) { add(sum, el('span', 'rs-level rs-n' + i, T.sev[i] + ' ' + n)); } });
        add(head, sum);
        var list = el('ul');
        m.recs.slice(0, expanded ? undefined : 4).forEach(function (r) {
            var li = el('li'), text = el('div', 'rs-text');
            add(text, el('strong', '', r.title), el('span', '', r.text));
            add(li, el('span', 'rs-level rs-n' + r.level, T.sev[r.level]), text, r.action ? button('rs-action', r.label, r.action) : null);
            add(list, li);
        });
        add(c, list);
        if (m.recs.length > 4) {
            var more = el('button', 'rs-more', expanded ? T.less : T.more + ' (' + m.recs.length + ')'); more.type = 'button';
            more.addEventListener('click', function () { expanded = !expanded; shown = ''; render(); $('p' + HOME).querySelector('.rs-more').focus(); });
            add(c, more);
        }
        return c;
    }
    function server(m) {
        var c = card(T.server, 'rs-server'), s = m.stats, dl = el('dl');
        function line(k, v) { if (v != null) { add(dl, el('dt', '', k), el('dd', '', v)); } }
        var bar = meter(s.used, T.memory); if (s.used > 0.9) { bar.classList.add('rs-critical'); }
        add(c, add(el('div', 'rs-mem'), el('span', '', T.memory), el('b', '', gb(s.used * s.total) + ' ' + T.of + ' ' + gb(s.total))), bar);
        if (s.load != null) { line(T.load, num(s.load)); }
        line(T.connected, s.agents == null ? null : num(s.agents)); line(T.users, s.users == null ? null : num(s.users));
        return add(c, dl, button('rs-more', T.openServer, { go: 6 }));
    }

    var render = safely(function () {
        if (window.xxcurrentView !== HOME || window.nodes == null || window.userinfo == null) { return; }
        ask();
        var m = model(), key = JSON.stringify(m);
        if (key === shown) { return; } // nothing changed: keep focus and tooltips
        shown = key;
        var body = el('div', 'rs-body'), tiles = el('div', 'rs-tiles');
        add(tiles,
            tile(T.served, num(m.served), T.of + ' ' + num(m.companies), m.companies ? m.served / m.companies : 0, { search: '' }),
            tile(T.devices, num(m.devices), null, null, { search: '' }),
            tile(T.online, num(m.online), T.of + ' ' + num(m.devices), m.devices ? m.online / m.devices : 0, { search: '', filter: '1' }),
            tile(T.sessions, m.ready ? num(m.week) : '…', null, null, { go: 3 }));
        add(body, tiles, add(el('div', 'rs-row-1' + (m.stats ? '' : ' rs-single') + (expanded ? ' rs-expanded' : '')), advisor(m), m.stats ? server(m) : null));
        var charts = add(el('div', 'rs-row-2' + (m.devices ? '' : ' rs-two')), activity(m));
        if (m.devices) { add(charts, bars(T.systems, m.systems), bars(T.top, m.top, 'g:')); }
        else { add(charts, add(el('section', 'rs-card rs-waiting'), el('p', 'rs-empty', T.noDevices))); }
        add(body, charts);
        var panel = $('p' + HOME), old = panel.querySelector('.rs-body');
        if (old) {
            var spots = 'button, .rs-column', at = Array.prototype.indexOf.call(old.querySelectorAll(spots), document.activeElement);
            old.replaceWith(body);
            if (at >= 0 && body.querySelectorAll(spots)[at]) { body.querySelectorAll(spots)[at].focus({ preventScroll: true }); }
        } else { add(panel, body); }
    });
    function soon() { if (timer == null) { timer = setTimeout(function () { timer = null; render(); }, 200); } }
    function ask() {
        if (asked || !window.meshserver) { return; }
        asked = true;
        window.meshserver.send({ action: 'events', limit: EVENT_LIMIT, tag: TAG });
        if (window.nodes.length && window.requestedLastConnects === false) { window.requestedLastConnects = true; window.meshserver.send({ action: 'lastconnects' }); }
    }

    /* ---------- Hooks into the stock page ---------- */
    var heard = safely(function (m) {
        if (m.action === 'serverstats') { stats = m; }
        else if (m.action === 'serverwarnings') { warnings = m.warnings || []; }
        else if (m.action === 'event' && log && m.event && ['relaylog', 'login', 'authfail'].indexOf(m.event.action) >= 0) { log.push(m.event); }
        soon();
    });
    var install = safely(function () {
        var stockGo = window.go, stockMessage = window.onMessage, column = $('column_l'), first = $('LeftMenuMyDevices'), topFirst = $('MainMenuMyDevices');
        if (typeof stockGo !== 'function' || typeof stockMessage !== 'function' || !column || !first || !topFirst || $('p' + HOME)) { return; }

        var panel = el('div'); panel.id = 'p' + HOME; panel.style.display = 'none';
        add(panel, add(el('header', 'rs-head'), el('h1', '', T.home), el('p', '', T.sub)));
        add(column, panel);

        var item = el('a', 'nav-link text-center text-white'); item.id = 'LeftMenuRsHome'; item.href = '#'; item.title = T.home;
        item.innerHTML = '<svg viewBox="0 0 20 18" aria-hidden="true"><path fill="currentColor" d="M10 .8 0 9.2l1.3 1.5L3 9.3V17h5v-5h4v5h5V9.3l1.7 1.4L20 9.2z"/></svg>';
        add(item, el('span', 'rs-label', T.home));
        item.addEventListener('click', function (e) { e.preventDefault(); window.go(HOME, e); });
        first.parentNode.insertBefore(item, first);
        var tab = el('td', 'topbar_td style3x', T.home); tab.id = 'MainMenuRsHome'; tab.tabIndex = 0;
        tab.addEventListener('mouseup', function (e) { window.go(HOME, e); });
        tab.addEventListener('keypress', function (e) { if (e.key === 'Enter') { window.go(HOME); } });
        topFirst.parentNode.insertBefore(tab, topFirst);

        window.go = function (x, event) {
            if (x === 1 && !event && !explicitView && !(window.xxcurrentView > 0)) { x = HOME; } // start page
            var r = stockGo.call(this, x, event), stack = window.goBackStack || [], view = window.xxcurrentView;
            var here = view === HOME || (view >= 9 && stack[stack.length - 1] === HOME);
            item.classList.toggle('lbbuttonsel2', here); tab.classList.toggle('fullselect', here);
            if (view === HOME) { shown = ''; render(); }
            return r;
        };
        window.onMessage = function (server, message) {
            if (message && message.action === 'events' && message.tag === TAG) { log = message.events || []; truncated = log.length >= EVENT_LIMIT; soon(); return; }
            var r = stockMessage.apply(this, arguments);
            if (message) { heard(message); }
            return r;
        };
    });
    install();
    });
})();
