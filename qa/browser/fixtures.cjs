// Synthetic responses for the production bundle. No backend or database is started.
const assert = require('node:assert/strict');
const { requiredCapabilities } = require('../../frontend/src/compatibility.ts');

const today = '2026-12-26';
const following = '2027-01-02';
const supervisor = {
  id: 'alternate', name: 'سرپرست جایگزین', code: '9001',
  role: 'supervisor', specialty: 'برق', active: true,
};
const line = {
  id: 'test-line', name: 'خط آزمایشی', hall: 'سالن نمونه', code: 'TEST', version: 3, active: true,
  profiles: [{ id: 'test-product', name: 'محصول آزمایشی', idealRate: 10 }], components: [],
};
const metrics = { runMinutes: 480, total: 1234, rejected: null, good: null, warnings: [] };
const paged = items => ({ items, page: 1, total: items.length, pageSize: 25, totalPages: items.length ? 1 : 0 });

function week(date, issued, token) {
  assert.ok([today, following].includes(date), 'Unexpected PM date ' + date);
  const future = date === following;
  const endDate = future ? '2027-01-08' : '2027-01-01';
  const items = [
    { planId: 'pump', title: 'بازدید پمپ ۱', token, issued },
    { planId: 'fan', title: 'بازدید فن', token: 'fan-v1', specialty: 'برق' },
    { planId: 'belt', title: 'بازدید تسمه', issued: !future },
    { planId: 'motor', title: 'بازدید موتور', reason: 'مسئول را بررسی کنید.' },
  ].map(item => ({
    templateId: 'sheet-' + item.planId, version: 1, templateVersion: 1,
    startDate: date, endDate, specialty: 'مکانیک', hall: 'سالن نمونه',
    supervisorName: 'سرپرست نمونه', supervisorId: 'original',
    token: '', reason: '', issued: false, canIssue: !future && !item.issued && !!item.token, ...item,
  }));
  return {
    today, date, startDate: date, endDate, year: 1405, month: 10, week: future ? 2 : 1,
    previousDate: future ? today : '2026-12-19', nextDate: future ? '2027-01-09' : following, items,
  };
}

function orderScenario(role) {
  const technician = role === 'technician';
  const work = {
    id: 'work', version: 3, title: 'بازرسی آزمایشی', type: 'GENERAL', hall: 'سالن نمونه',
    workDate: today, durationMinutes: 60, startTime: '08:00', endTime: '09:00',
    participants: [{ personId: 'worker', personName: 'مجری نمونه', minutes: 60, gradingPolicy: 'head-only-v1' }],
    status: technician ? 'draft' : 'head', canEdit: technician, canDecide: !technician,
    decisionStage: 'head', parts: [], checklist: [],
  };
  let draft;
  return (action, request, query) => {
    switch (action) {
      case 'GET /api/performance':
        assert.equal(query.get('scope'), 'own');
        return { json: { totals: { score: 0, hours: 0, activityCount: 0 }, people: [], details: [] } };
      case 'GET /api/pm/tasks':
        return { json: paged([]) };
      case 'GET /api/orders': {
        const orders = draft && !query.has('view') ? [draft, work] : [work];
        return { json: { ...paged(orders), orders } };
      }
      case 'GET /api/orders/work':
        return { json: work };
      case 'POST /api/orders':
        assert.equal(draft, undefined, 'Retry must reuse the persisted draft');
        draft = { ...request.postDataJSON(), id: 'draft', status: 'draft', version: 1 };
        return { json: draft };
      case 'POST /api/orders/draft/submit':
        assert.equal(request.postDataJSON().version, draft.version);
        return { status: 409, json: { error: 'ارسال آزمایشی ناموفق بود.' } };
      case 'GET /api/orders/draft':
        return { json: draft };
      case 'PUT /api/orders/draft':
        assert.equal(request.postDataJSON().version, draft.version);
        draft = { ...draft, ...request.postDataJSON(), version: draft.version + 1 };
        return { json: draft };
      case 'POST /api/orders/work/decision':
        assert.equal(role, 'head');
        assert.deepEqual(request.postDataJSON(), {
          version: 3, decision: 'approve', participantScores: [{ personId: 'worker', coefficient: '0' }], reason: '',
        });
        Object.assign(work, { version: 4, status: 'completed', canDecide: false });
        return { json: work };
      case 'GET /api/reports/activities': {
        const completed = work.status === 'completed' && query.get('from') <= today && today <= query.get('to');
        const totals = { activityCount: completed ? 1 : 0, workMinutes: completed ? 60 : 0 };
        const items = completed ? [{ ...totals, hall: work.hall, line: '' }] : [];
        return { json: { ...paged(items), totalOrders: totals.activityCount, totalGroups: items.length, totals } };
      }
      default:
        throw new Error('Unmocked request ' + action);
    }
  };
}

function createApi({ role = 'head', conflict = false, incompatible = false, orders = false, emptyLines = false } = {}) {
  const user = { id: 'test-user', role, name: 'کاربر آزمایشی', code: '9000', active: true };
  const orderResponse = orders && orderScenario(role);
  const calls = [], issues = [], saves = [], previews = [];
  const lines = emptyLines ? [] : [line];
  let issued = false, token = 'pump-v1';
  const csrfToken = 'synthetic-browser-test';

  function respond(request, url) {
    const path = url.pathname;
    const query = url.searchParams;
    const action = request.method() + ' ' + path;
    calls.push(action);
    if (['POST', 'PUT'].includes(request.method())) {
      assert.equal(request.headers()['x-app-request'], '1');
      assert.equal(request.headers()['x-csrf-token'], csrfToken);
    }
    switch (action) {
      case 'GET /api/health':
        return { json: {
          status: 'ok', apiVersion: 8, schemaVersion: 13, databaseProvider: 'postgresql',
          databaseVersionNum: 170000, productionAccepted: false,
          capabilities: incompatible ? [] : requiredCapabilities,
        } };
      case 'GET /api/auth/me':
        return { json: { user, csrfToken } };
      case 'GET /api/bootstrap':
        assert.equal(query.get('catalogMode'), 'paged');
        return { json: { assets: [], parts: [], people: [], specialties: [], locations: orders ? ['سالن نمونه'] : [], catalogPaging: true } };
      case 'GET /api/pm/setup':
        return { json: { summary: { active: 4, issued: issued ? 2 : 1, ready: 0, needsReview: 1, readyDueThisWeek: 0 } } };
      case 'GET /api/pm/registry/forms':
        return { json: paged([]) };
      case 'GET /api/pm/weekly-issue-summary':
        assert.equal(role, 'head');
        return { json: {
          current: { startDate: today, ready: issued ? 1 : 2, issued: issued ? 2 : 1, blocked: 1 },
          previous: { ready: 0 }, upcoming: { ready: 0 },
        } };
      case 'GET /api/pm/weekly-issue':
        assert.equal(role, 'head');
        return { json: week(query.get('date') ?? today, issued, token) };
      case 'GET /api/pm/weekly-issue/pump':
        assert.equal(query.get('token'), token);
        assert.equal(query.get('date'), today);
        return { json: { title: 'برگه نمونه', version: 1, originalParagraphs: ['کنترل نشتی پمپ'], tables: [] } };
      case 'GET /api/catalog/people':
        if (!query.has('ids')) {
          assert.equal(query.get('role'), 'supervisor');
          assert.equal(query.get('active'), 'true');
        }
        return { json: paged([supervisor]) };
      case 'POST /api/pm/weekly-issue':
        assert.equal(role, 'head');
        issues.push(request.postDataJSON());
        if (conflict && issues.length === 1) {
          token = 'pump-v2';
          return { status: 409, json: { error: 'برنامه تغییر کرده است.' } };
        }
        issued = true;
        return { json: { generated: 1, alreadyIssued: 0 } };
      case 'GET /api/oee/lines':
        return { json: paged(lines) };
      case 'POST /api/oee/lines/import': {
        const body = request.postDataJSON();
        assert.deepEqual(body, { lines: [{ code: 'QA-2', name: 'پرکن نمونه' }] });
        const items = body.lines.map(item => {
          const existing = lines.find(l => l.code === item.code);
          if (existing) return { ...item, active: existing.active, created: false, id: existing.id };
          const created = { ...item, active: true, created: true, id: 'qa-import' };
          lines.push({ ...created, components: [], profiles: [], hall: '', version: 1 });
          return created;
        });
        return { json: { items, created: items.filter(x => x.created).length } };
      }
      case 'GET /api/oee/report': {
        assert.equal(query.get('view'), 'summary');
        const sample = { runMinutes: 690, technicalMinutes: 30, failureCount: 1,
          total: 13800, actualRate: 20, technicalAvailability: 95.833333,
          mtbfMinutes: 690, mttrRestorationMinutes: 30, technicalStopToRunPercent: 4.3478, warnings: [] };
        const machine = { id: line.id, code: 'TEST', name: 'خط آزمایشی', shifts: 1, metrics: sample };
        return { json: { ...paged([{ lineId: line.id, id: 'shift-1', workDate: today, state: 'final',
          lineSnapshot: { name: machine.name }, shift: 'morning', metrics: sample }]),
          finalCount: 1, metrics: sample, machines: [machine] } };
      }
      case 'POST /api/oee/lines': {
        assert.equal(role, 'head');
        assert.equal(lines.length, 0);
        const created = { ...request.postDataJSON(), id: 'manual-line', version: 1 };
        lines.push(created);
        return { json: created };
      }
      case 'GET /api/oee/day': {
        const selected = lines.find(item => item.id === query.get('lineId'));
        assert.ok(selected, 'Unknown line');
        if (selected.id === 'qa-import') {
          assert.ok(['2026-10-23','2026-10-24'].includes(query.get('date')), 'Unexpected imported day');
        } else assert.equal(query.get('date'), today);
        return { json: { line: selected, sheets: [] } };
      }
      case 'POST /api/oee/preview':
        previews.push(request.postDataJSON());
        return { json: { metrics: emptyLines ? { runMinutes: 720, total: null, warnings: [] } : metrics } };
      case 'POST /api/oee/sheets': {
        assert.equal(role, 'planner');
        const body = request.postDataJSON();
        saves.push(body);
        return { json: { ...body, version: body.version + 1, metrics, lineSnapshot: line, updatedBy: user.name } };
      }
      default:
        if (orderResponse) return orderResponse(action, request, query);
        throw new Error('Unmocked request ' + action);
    }
  }
  return { respond, calls, issues, previews, saves, lines };
}

module.exports = { createApi };
