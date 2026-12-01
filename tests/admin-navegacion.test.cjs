'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'admin.html'), 'utf8');
const start = html.indexOf('        async function showSection(sectionId)');
const end = html.indexOf('        function logout()', start);
assert.ok(start >= 0 && end > start);

function classList(initial = []) {
    const values = new Set(initial);
    return {
        add: value => values.add(value),
        remove: value => values.delete(value),
        contains: value => values.has(value),
        toggle(value, enabled) {
            if (enabled === undefined) enabled = !values.has(value);
            if (enabled) values.add(value);
            else values.delete(value);
            return enabled;
        }
    };
}

function setup() {
    const toggle = { attrs: {}, focusCount: 0, setAttribute(key, value) { this.attrs[key] = value; }, focus() { this.focusCount++; } };
    const close = { focusCount: 0, focus() { this.focusCount++; } };
    const sidebar = { classList: classList(), querySelector: () => close };
    const body = { classList: classList() };
    const sections = {
        dashboard: { classList: classList(['active']) },
        foros: { classList: classList() }
    };
    function nav(active) {
        return {
            classList: classList(active ? ['active'] : []),
            attrs: active ? { 'aria-current': 'page' } : {},
            setAttribute(key, value) { this.attrs[key] = value; },
            removeAttribute(key) { delete this.attrs[key]; }
        };
    }
    const navs = { dashboard: nav(true), foros: nav(false) };
    const storage = {};
    const context = {
        window: { innerWidth: 390 },
        sessionStorage: { setItem(key, value) { storage[key] = value; } },
        closeContentPreview() {},
        document: {
            body,
            getElementById: id => id === 'sidebar' ? sidebar : sections[id],
            querySelector: selector => selector === '.mobile-menu-toggle' ? toggle : navs[selector.match(/data-section="([^"]+)"/)[1]],
            querySelectorAll: selector => selector === '.nav-item' ? Object.values(navs) : Object.values(sections)
        }
    };
    vm.runInNewContext(html.slice(start, end), context);
    return { context, sidebar, body, toggle, close, navs, sections, storage };
}

test('el menú móvil abre y cierra con estado y foco sincronizados', () => {
    const h = setup();
    h.context.toggleMobileMenu();
    assert.equal(h.sidebar.classList.contains('open'), true);
    assert.equal(h.body.classList.contains('mobile-nav-open'), true);
    assert.equal(h.toggle.attrs['aria-expanded'], 'true');
    assert.equal(h.close.focusCount, 1);
    h.context.toggleMobileMenu(false);
    assert.equal(h.sidebar.classList.contains('open'), false);
    assert.equal(h.body.classList.contains('mobile-nav-open'), false);
    assert.equal(h.toggle.attrs['aria-expanded'], 'false');
    assert.equal(h.toggle.focusCount, 1);
});

test('al navegar se actualiza la sección activa y se cierra el menú móvil', async () => {
    const h = setup();
    h.context.toggleMobileMenu();
    await h.context.showSection('foros');
    assert.equal(h.storage.activeSection, 'foros');
    assert.equal(h.sections.dashboard.classList.contains('active'), false);
    assert.equal(h.sections.foros.classList.contains('active'), true);
    assert.equal(h.navs.dashboard.attrs['aria-current'], undefined);
    assert.equal(h.navs.foros.attrs['aria-current'], 'page');
    assert.equal(h.sidebar.classList.contains('open'), false);
});
