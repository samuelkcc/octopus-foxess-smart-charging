import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const source = await readFile(new URL('../src/app.js', import.meta.url), 'utf8');

function extractFunction(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `Missing ${name}`);
  const bodyStart = source.indexOf('{', start);
  let depth = 0;
  for (let index = bodyStart; index < source.length; index++) {
    if (source[index] === '{') depth++;
    if (source[index] === '}') depth--;
    if (depth === 0) return source.slice(start, index + 1);
  }
  throw new Error(`Unclosed function ${name}`);
}

const formatTelemetryNumber = new Function(`
  ${extractFunction('formatTelemetryNumber')}
  return formatTelemetryNumber;
`)();

assert.equal(formatTelemetryNumber(2.4299999999999997), '2.43');
assert.equal(formatTelemetryNumber('100'), '100.00');
assert.equal(formatTelemetryNumber(null), '--');

const utilities = new Function(`
  const window = { activeFoxGroups: [] };
  ${extractFunction('isActiveFoxSchedule')}
  ${extractFunction('isFoxScheduleActiveAt')}
  ${extractFunction('getActiveFoxScheduleAt')}
  ${extractFunction('getEffectiveFoxWorkMode')}
  ${extractFunction('getScheduleCutoffMode')}
  ${extractFunction('reportsBackupCutoff')}
  ${extractFunction('foxScheduleSettingsKey')}
  ${extractFunction('scheduleFingerprint')}
  ${extractFunction('prepareFoxSchedulePayload')}
  ${extractFunction('getActiveAgreement')}
  ${extractFunction('selectActiveElectricityTariffs')}
  ${extractFunction('getProductCodeFromTariffCode')}
  ${extractFunction('assertValidOctopusGraphqlResponse')}
  ${extractFunction('getLinkedDeviceLabel')}
  ${extractFunction('getRateAtTime')}
  ${extractFunction('getTariffSlotsForDate')}
  ${extractFunction('buildIntelligentGoFixedRates')}
  ${extractFunction('getWeeklyModePeriods')}
  ${extractFunction('getWeeklyForcedChargePeriods')}
  ${extractFunction('getWeeklyForcedDischargePeriods')}
  ${extractFunction('getUpcomingSmartDispatches')}
  ${extractFunction('getRoundedSmartDispatchMinutes')}
  ${extractFunction('getSmartDispatchMinuteRanges')}
  ${extractFunction('rollingMinuteRanges')}
  ${extractFunction('buildAutomationTimeline')}
  ${extractFunction('selectRollingSchedule')}
  ${extractFunction('resolveAutomationMinute')}
  ${extractFunction('buildScheduleGroupsFromTimeline')}
  ${extractFunction('getForceChargeOverviewLabel')}
  ${extractFunction('getAutoResumeSource')}
  ${extractFunction('getAutoResumeUntil')}
  ${extractFunction('isScheduleMinuteSuppressed')}
  return { window, isFoxScheduleActiveAt, getActiveFoxScheduleAt, getEffectiveFoxWorkMode, scheduleFingerprint, prepareFoxSchedulePayload, getActiveAgreement, selectActiveElectricityTariffs, getProductCodeFromTariffCode, assertValidOctopusGraphqlResponse, getLinkedDeviceLabel, getRateAtTime, getTariffSlotsForDate, buildIntelligentGoFixedRates, getWeeklyForcedChargePeriods, getWeeklyForcedDischargePeriods, getUpcomingSmartDispatches, getRoundedSmartDispatchMinutes, resolveAutomationMinute, buildScheduleGroupsFromTimeline, getForceChargeOverviewLabel, getAutoResumeSource, getAutoResumeUntil, isScheduleMinuteSuppressed, buildAutomationTimeline, selectRollingSchedule, reportsBackupCutoff };
`)();

const tariffNow = new Date('2026-07-26T12:00:00Z');
const importAgreement = { tariff_code: 'E-1R-INTELLI-VAR-24-10-29-A', valid_from: '2026-01-01T00:00:00Z', valid_to: null };
const exportAgreement = { tariff_code: 'E-1R-OUTGOING-SEG-20-05-13-A', valid_from: '2026-02-01T00:00:00Z', valid_to: null };
const tariffSelections = utilities.selectActiveElectricityTariffs({
  properties: [
    {
      electricity_meter_points: [
        { mpan: 'export-first', is_export: true, agreements: [exportAgreement] }
      ]
    },
    {
      electricity_meter_points: [
        {
          mpan: 'import-second',
          is_export: false,
          agreements: [
            { tariff_code: 'E-1R-OLD-IMPORT-A', valid_from: '2025-01-01T00:00:00Z', valid_to: '2026-01-01T00:00:00Z' },
            importAgreement
          ]
        }
      ]
    }
  ]
}, tariffNow);
assert.equal(tariffSelections.importTariff.meterPoint.mpan, 'import-second', 'SEG export meter points must never replace the import tariff');
assert.equal(tariffSelections.importTariff.agreement.tariff_code, importAgreement.tariff_code);
assert.equal(tariffSelections.exportTariff.meterPoint.mpan, 'export-first');
assert.equal(tariffSelections.exportTariff.agreement.tariff_code, exportAgreement.tariff_code);
assert.equal(utilities.getProductCodeFromTariffCode(importAgreement.tariff_code), 'INTELLI-VAR-24-10-29');
assert.equal(utilities.getLinkedDeviceLabel({ provider: null, chargePointMake: 'Ohme', vehicleMake: 'Peugeot', status: 'Live' }), 'OHME');
assert.equal(utilities.getLinkedDeviceLabel({ provider: null, chargePointMake: null, vehicleMake: 'Peugeot', status: 'Live' }), 'PEUGEOT');
assert.equal(utilities.getLinkedDeviceLabel(null), 'NOT REPORTED');
assert.throws(
  () => utilities.assertValidOctopusGraphqlResponse({
    errors: [{ message: 'Too many requests.', extensions: { errorDescription: 'There were too many requests. Please try again later.' } }],
    data: { plannedDispatches: null }
  }, { requireDispatches: true }),
  /too many requests/i,
  'A rate-limited response must never be treated as an empty Smart Dispatch schedule'
);
assert.throws(
  () => utilities.assertValidOctopusGraphqlResponse({ data: { plannedDispatches: null } }, { requireDispatches: true }),
  /did not return a Smart Dispatch schedule/,
  'A missing dispatch field must preserve the last authoritative worker snapshot'
);
assert.throws(
  () => utilities.assertValidOctopusGraphqlResponse({
    data: { plannedDispatches: [{ startDt: 'unavailable', endDt: '2026-11-22T11:00:00Z' }] }
  }, { requireDispatches: true }),
  /invalid Smart Dispatch window/
);
assert.deepEqual(
  utilities.assertValidOctopusGraphqlResponse({ data: { plannedDispatches: [] } }, { requireDispatches: true }),
  { plannedDispatches: [] },
  'A successful empty dispatch array remains a valid authoritative response'
);
assert.equal(
  utilities.getRateAtTime(
    [{ valid_from: '2022-02-01T00:00:00Z', valid_to: null, value_inc_vat: 4.1 }],
    tariffNow
  ).value_inc_vat,
  4.1,
  'A fixed SEG rate with no end date must remain active'
);

const fixedIogRates = utilities.buildIntelligentGoFixedRates(
  [{ valid_from: '2026-07-05T23:00:00Z', valid_to: null, value_inc_vat: 31.31604 }],
  [{ valid_from: '2026-07-05T23:00:00Z', valid_to: null, value_inc_vat: 7.99995 }],
  new Date(2026, 8, 1, 12, 0, 0)
);
assert.equal(fixedIogRates.length, 144, 'Fixed IOG fallback must cover yesterday, today, and tomorrow');
const localRateAt = (hour, minute) => fixedIogRates.find(rate => {
  const start = new Date(rate.valid_from);
  return start.getFullYear() === 2026
    && start.getMonth() === 8
    && start.getDate() === 1
    && start.getHours() === hour
    && start.getMinutes() === minute;
});
assert.equal(localRateAt(23, 30).value_inc_vat, 7.99995, 'Fixed IOG must switch to the night rate at 23:30');
assert.equal(localRateAt(5, 0).value_inc_vat, 7.99995, 'Fixed IOG night rate must remain active through 05:00');
assert.equal(localRateAt(5, 30).value_inc_vat, 31.31604, 'Fixed IOG must switch to the day rate at 05:30');
const fixedExportSlots = utilities.getTariffSlotsForDate(
  [{ valid_from: '2022-02-01T00:00:00Z', valid_to: null, value_inc_vat: 4.1 }],
  tariffNow
);
assert.equal(fixedExportSlots.length, 48, 'A fixed SEG rate must expand across every half-hour of the selected day');
assert.ok(fixedExportSlots.every(slot => slot.value_inc_vat === 4.1));
assert.equal(
  utilities.getActiveAgreement(
    { agreements: [{ tariff_code: 'FUTURE', valid_from: '2026-08-01T00:00:00Z', valid_to: null }, importAgreement] },
    tariffNow
  ).tariff_code,
  importAgreement.tariff_code,
  'A future agreement must not replace the tariff active today'
);

const sampleGroups = Array.from({ length: 7 }, (_, index) => ({
  startHour: index,
  startMinute: 0,
  endHour: index,
  endMinute: 30,
  workMode: 'ForceCharge',
  extraParam: { fdSoc: 80 }
}));

const prepared = utilities.prepareFoxSchedulePayload(sampleGroups);
assert.equal(prepared.activeGroups.length, 5);
assert.equal(prepared.paddedGroups.length, 5);
assert.equal(prepared.droppedCount, 2);
assert.ok(prepared.paddedGroups.every(group => group.enable === 1));

const sparse = utilities.prepareFoxSchedulePayload(sampleGroups.slice(0, 2));
assert.equal(sparse.activeGroups.length, 2);
assert.equal(sparse.paddedGroups.filter(group => group.enable === 0).length, 3);
const preparedAgain = utilities.prepareFoxSchedulePayload(sparse.paddedGroups);
assert.equal(preparedAgain.activeGroups.length, 2, 'Disabled padding must stay disabled on reuse');
const foxResponsePadding = sparse.paddedGroups.map(group => {
  const { enable, ...withoutEnable } = group;
  return withoutEnable;
});
const preparedFoxResponse = utilities.prepareFoxSchedulePayload(foxResponsePadding);
assert.equal(preparedFoxResponse.activeGroups.length, 2, '00:00 Self-Use padding without an enable flag must stay disabled');

utilities.window.activeFoxGroups = [
  { startHour: 10, startMinute: 0, endHour: 10, endMinute: 30, workMode: 'ForceCharge', enable: 1 }
];
assert.equal(
  utilities.getActiveFoxScheduleAt(new Date(2026, 6, 26, 10, 21)).workMode,
  'ForceCharge',
  'An active scheduler group must override the base SelfUse setting in the displayed effective mode'
);
assert.equal(
  utilities.getEffectiveFoxWorkMode('SelfUse', new Date(2026, 6, 26, 10, 21)),
  'ForceCharge',
  'The Current Device Mode card must show the effective scheduled mode'
);
assert.equal(utilities.getActiveFoxScheduleAt(new Date(2026, 6, 26, 10, 31)), null);
assert.equal(
  utilities.getEffectiveFoxWorkMode('SelfUse', new Date(2026, 6, 26, 10, 31)),
  'SelfUse',
  'The base mode must return when no scheduler group is active'
);
assert.equal(
  utilities.isFoxScheduleActiveAt(
    { startHour: '10', startMinute: '0', endHour: '10', endMinute: '30', workMode: 'ForceCharge', enable: '0' },
    new Date(2026, 6, 26, 10, 21)
  ),
  false,
  'String-valued disabled scheduler groups must never override the device mode'
);
assert.equal(
  utilities.isFoxScheduleActiveAt(
    { startHour: 23, startMinute: 30, endHour: 5, endMinute: 30, workMode: 'ForceCharge', enable: 1 },
    new Date(2026, 6, 26, 2, 0)
  ),
  true,
  'Effective mode detection must support an overnight scheduler group'
);

assert.equal(
  utilities.scheduleFingerprint([{ ...sampleGroups[0], extraParam: undefined }]),
  utilities.scheduleFingerprint([{ ...sampleGroups[0], fdSoc: 100, extraParam: undefined }]),
  'Default ForceCharge SOC should compare as 100%'
);

const weeklyOvernight = utilities.getWeeklyForcedChargePeriods({
  enabled: true,
  startTime: '23:30',
  endTime: '05:30',
  days: [2, 3]
}, new Date(2026, 6, 22, 12, 0));
assert.deepEqual(weeklyOvernight.map(period => [period.startHour, period.startMinute, period.endHour, period.endMinute]), [
  [0, 0, 5, 30],
  [23, 30, 23, 59]
], 'An overnight rule must be split into the two periods FoxESS accepts');
assert.deepEqual(
  utilities.getWeeklyForcedChargePeriods({ enabled: true, startTime: '23:30', endTime: '05:30', days: [1] }, new Date(2026, 6, 21, 12, 0)).map(period => [period.startHour, period.startMinute, period.endHour, period.endMinute]),
  [[0, 0, 5, 30]],
  'Tuesday must retain Monday night only until the morning boundary'
);
assert.deepEqual(
  utilities.getWeeklyForcedChargePeriods({ enabled: true, startTime: '23:30', endTime: '05:30', days: [2] }, new Date(2026, 6, 21, 12, 0)).map(period => [period.startHour, period.startMinute, period.endHour, period.endMinute]),
  [[23, 30, 23, 59]],
  'Tuesday selection must not create an early Tuesday period from Monday night'
);
assert.deepEqual(utilities.getWeeklyForcedChargePeriods({ enabled: true, startTime: '05:30', endTime: '05:30', days: [1] }, new Date(2026, 6, 20, 12, 0)), []);

const eveningDispatchCheck = new Date(2026, 7, 19, 20, 21);
const upcomingDispatches = utilities.getUpcomingSmartDispatches([
  { startDt: '2026-08-19T21:30:00+01:00', endDt: '2026-08-19T22:00:00+01:00' },
  { startDt: '2026-08-20T02:00:00+01:00', endDt: '2026-08-20T03:00:00+01:00' },
  { startDt: '2026-08-20T03:30:00+01:00', endDt: '2026-08-20T04:00:00+01:00' },
  { startDt: '2026-08-20T05:00:00+01:00', endDt: '2026-08-20T05:30:00+01:00' },
  { startDt: '2026-08-20T21:30:00+01:00', endDt: '2026-08-20T22:00:00+01:00' },
  { startDt: 'invalid', endDt: 'invalid' }
], eveningDispatchCheck);
assert.deepEqual(
  upcomingDispatches.map(dispatch => dispatch.start.toISOString()),
  [
    '2026-08-19T20:30:00.000Z',
    '2026-08-20T01:00:00.000Z',
    '2026-08-20T02:30:00.000Z',
    '2026-08-20T04:00:00.000Z'
  ],
  'The FoxESS schedule must include every valid dispatch in the next 24 hours, including slots after midnight'
);

assert.deepEqual(
  utilities.getRoundedSmartDispatchMinutes(
    new Date(2026, 7, 24, 18, 11),
    new Date(2026, 7, 24, 18, 41)
  ),
  { startMinute: 18 * 60, endMinute: 19 * 60 },
  'An 18:11 Smart Dispatch must cover the complete 18:00-19:00 half-hour slots'
);
assert.deepEqual(
  utilities.getRoundedSmartDispatchMinutes(
    new Date(2026, 7, 24, 23, 51),
    new Date(2026, 7, 25, 0, 21)
  ),
  { startMinute: 23 * 60 + 30, endMinute: 30 },
  'Half-hour dispatch rounding must preserve an overnight period'
);

const dischargeOvernight = utilities.getWeeklyForcedDischargePeriods({
  enabled: true,
  startTime: '23:30',
  endTime: '05:30',
  days: [2, 3]
}, new Date(2026, 6, 22, 12, 0), 12);
assert.deepEqual(
  dischargeOvernight.map(period => [period.startHour, period.startMinute, period.endHour, period.endMinute, period.workMode, period.extraParam.fdSoc]),
  [[0, 0, 5, 30, 'ForceDischarge', 12], [23, 30, 23, 59, 'ForceDischarge', 12]],
  'Scheduled discharging must support the same overnight split and minimum SOC limit as charging'
);

const dispatchMinute = { workMode: 'ForceCharge', finalFdSoc: 80, source: 'dispatch' };
const priceChargeMinute = { workMode: 'ForceCharge', finalFdSoc: 80, source: 'price' };
const dischargeMinute = { workMode: 'ForceDischarge', finalFdSoc: 11, source: 'export' };
assert.equal(
  utilities.resolveAutomationMinute(dispatchMinute, dischargeMinute, {
    pauseDischargeDuringDispatch: true,
    disableForcedChargeDuringDischarge: true
  }),
  dispatchMinute,
  'Smart Dispatch must win while the default discharge pause safeguard is enabled'
);
assert.equal(
  utilities.resolveAutomationMinute(priceChargeMinute, dischargeMinute, {
    pauseDischargeDuringDispatch: true,
    disableForcedChargeDuringDischarge: true
  }),
  dischargeMinute,
  'Discharging must replace an ordinary forced-charge minute when its default conflict safeguard is enabled'
);
assert.equal(
  utilities.resolveAutomationMinute(priceChargeMinute, dischargeMinute, {
    pauseDischargeDuringDispatch: true,
    disableForcedChargeDuringDischarge: false
  }),
  priceChargeMinute,
  'Forced charging must win when the user turns off the discharge-overrides-charge safeguard'
);
assert.equal(
  utilities.resolveAutomationMinute(dispatchMinute, dischargeMinute, {
    pauseDischargeDuringDispatch: false,
    disableForcedChargeDuringDischarge: true
  }),
  dischargeMinute,
  'Discharging may replace Smart Dispatch only after the user explicitly disables dispatch protection'
);
assert.equal(
  utilities.resolveAutomationMinute(priceChargeMinute, dispatchMinute, {}),
  dispatchMinute,
  'Smart Dispatch must replace an overlapping ordinary Forced Charge minute'
);

const mergedTimeline = new Array(1440).fill(null);
for (let minute = 0; minute < 330; minute++) {
  mergedTimeline[minute] = {
    workMode: 'ForceCharge',
    finalFdSoc: 100,
    source: minute >= 60 && minute < 180 ? 'dispatch' : 'weekly'
  };
}
const mergedGroups = utilities.buildScheduleGroupsFromTimeline(mergedTimeline, 11, 5000);
assert.equal(mergedGroups.length, 1, 'FoxESS-equivalent adjacent charge periods must stay merged despite different UI sources');
assert.deepEqual(
  [mergedGroups[0].startHour, mergedGroups[0].startMinute, mergedGroups[0].endHour, mergedGroups[0].endMinute],
  [0, 0, 5, 30]
);
assert.equal(mergedGroups[0].extraParam.schSource, 'weekly', 'The base weekly source must remain available for display and Auto-Resume');

const priorityTimeline = new Array(1440).fill(null);
for (let minute = 18 * 60; minute < 20 * 60; minute++) {
  priorityTimeline[minute] = { workMode: 'ForceCharge', finalFdSoc: 100, source: 'weekly' };
}
for (let minute = 18 * 60 + 30; minute < 19 * 60; minute++) {
  priorityTimeline[minute] = { workMode: 'ForceCharge', finalFdSoc: 80, source: 'dispatch' };
}
const priorityGroups = utilities.buildScheduleGroupsFromTimeline(priorityTimeline, 11, 5000);
assert.deepEqual(
  priorityGroups.map(group => [group.startHour, group.startMinute, group.endHour, group.endMinute, group.extraParam.fdSoc, group.extraParam.schSource]),
  [[18, 0, 18, 30, 100, 'weekly'], [18, 30, 19, 0, 80, 'dispatch'], [19, 0, 20, 0, 100, 'weekly']],
  'Smart Dispatch must take priority while weekly Forced Charge fills both remaining gaps'
);
assert.equal(utilities.getForceChargeOverviewLabel(['dispatch', 'weekly']), 'Smart Dispatch + Weekly Charge');
assert.equal(utilities.getForceChargeOverviewLabel(['dispatch']), 'Smart Dispatch');
assert.equal(utilities.getForceChargeOverviewLabel(['weekly']), 'Weekly Forced Charge');

assert.equal(utilities.getAutoResumeSource(['weekly'], false), 'weekly');
assert.equal(utilities.getAutoResumeSource(['price'], false), 'price');
assert.equal(utilities.getAutoResumeSource(['dispatch'], false), null, 'A completed Smart Dispatch must naturally return to the base mode rather than create an Auto-Resume lock');
assert.equal(utilities.getAutoResumeSource(['weekly', 'dispatch'], true), null, 'Auto-Resume must not cancel an active Smart Dispatch');
const weeklyConfig = { enabled: true, startTime: '23:30', endTime: '05:30', days: [3] };
const overnightResumeUntil = utilities.getAutoResumeUntil('weekly', mergedGroups[0], new Date(2026, 6, 22, 23, 45), weeklyConfig);
assert.equal(overnightResumeUntil.getTime(), new Date(2026, 6, 23, 5, 30).getTime(), 'Late-night Auto-Resume lock must end after midnight');
const fulfilledWeekly = { source: 'weekly', until: new Date(2026, 6, 23, 5, 30).getTime() };
assert.equal(utilities.isScheduleMinuteSuppressed(fulfilledWeekly, 'weekly', new Date(2026, 6, 23, 2, 0).getTime()), true);
assert.equal(utilities.isScheduleMinuteSuppressed(fulfilledWeekly, 'dispatch', new Date(2026, 6, 23, 2, 0).getTime()), false, 'Smart Dispatch must survive weekly Auto-Resume');
assert.equal(utilities.isScheduleMinuteSuppressed(fulfilledWeekly, 'weekly', new Date(2026, 6, 23, 23, 30).getTime()), false, 'The next nightly schedule must remain available');

const rollingOptions = {
  isAutoDispatch: true, cutoffBackup: true, minSoc: 11, applyDispatchLimit: true, dispatchSocLimit: 90,
  weeklyForce: { enabled: true, startTime: '23:30', endTime: '05:30', days: [0, 1, 2, 3, 4, 5, 6] },
  weeklyDischarge: { enabled: false }, automationDispatches: []
};
const rollingDate = (day, hours, minutes = 0) => new Date(2026, 11, day, hours, minutes);
const dispatchWindow = (start, end) => ({startDt: start.toISOString(), endDt: end.toISOString()});
const dayGroups = now => utilities.buildScheduleGroupsFromTimeline(
  utilities.buildAutomationTimeline(now, rollingOptions, true), 11, 5000, true
);
const planFor = now => utilities.selectRollingSchedule(dayGroups(now), dayGroups(rollingDate(2, 0)), now);
assert.deepEqual(planFor(rollingDate(1, 9, 45)).rows.map(({start, end, mode}) => [start,end,mode]),
  [[0,330,'ForceCharge'],[330,1410,'SelfUse'],[1410,1440,'ForceCharge']]);
rollingOptions.automationDispatches = [
  dispatchWindow(rollingDate(1, 12, 11), rollingDate(1, 12, 53)),
  dispatchWindow(rollingDate(1, 16, 8), rollingDate(1, 16, 49))
];
const queued = planFor(rollingDate(1, 9, 45));
assert.equal(queued.groups.length, 5);
assert.equal(queued.rows.at(-1).state, 'queued');
assert.equal(planFor(rollingDate(1, 12)).rows.at(-1).state, 'pending');
rollingOptions.automationDispatches = [dispatchWindow(rollingDate(1, 22, 45), rollingDate(2, 0, 35))];
const overnightPlan = planFor(rollingDate(1, 22));
assert(overnightPlan.groups.some(g => g.startHour === 0 && g.endHour === 1 &&
  g.extraParam?.fdSoc === 90 && g.extraParam?.secondWorkMode === 'Backup'));
assert(overnightPlan.rows.every(row => row.start > 240 || row.end === 330),
  'Tomorrow’s dispatch must only be preloaded, not projected onto the earlier part of today');
const backupGroup = overnightPlan.groups.find(g => g.extraParam?.secondWorkMode === 'Backup');
assert.notEqual(utilities.scheduleFingerprint([backupGroup]), utilities.scheduleFingerprint([{
  ...backupGroup, extraParam: {...backupGroup.extraParam, secondWorkMode: 'Standby'}
}]));
assert(utilities.reportsBackupCutoff({groups: [], properties: {secondworkmode: {enumList: ['Backup']}}}));
assert.equal(utilities.reportsBackupCutoff({groups: [], properties: {workMode: {enumList: ['Backup']}}}),false);
assert(!utilities.prepareFoxSchedulePayload([backupGroup]).paddedGroups[0].extraParam.schSource);

assert.doesNotMatch(source, /localStorage\.setItem\(['"](?:octoAcc|octoApi|foxSn|foxToken|gasUrl)['"]/);
assert.match(source, /if \(refreshTimerId !== null\) clearInterval\(refreshTimerId\)/);
assert.match(source, /function scheduleFoxScheduleReadbacks\(\)[\s\S]*?\[1000, 5000, 15000\]/, 'A worker-confirmed dispatch must trigger prompt FoxESS REST readbacks in the visible dashboard');
assert.match(source, /workerOnlyQuery = window\.linuxRuntime && window\.linuxRole === 'worker'[\s\S]*?shouldFetchDispatches = !window\.linuxRuntime \|\| workerOnlyQuery/, 'A Pi dashboard must never query an independent Octopus dispatch schedule');
assert.match(source, /await publishLinuxDispatchSnapshot\(dispatches, dispatchEnabled \? 'syncing' : 'disabled'\)/, 'The worker must publish a new dispatch revision as syncing before applying it');
assert.match(source, /'X-Octopus-Worker': '1'/, 'Worker publications must use an explicit loopback-only marker when Referrer-Policy suppresses the Referer');
assert.match(source, /day-unit-rates\//, 'Fixed Intelligent Octopus tariffs must fall back to their four-rate day endpoint');
assert.match(source, /night-unit-rates\//, 'Fixed Intelligent Octopus tariffs must fall back to their four-rate night endpoint');
assert.match(source, /isAutoDispatch \? 'confirmed' : 'disabled';[\s\S]*?await publishLinuxDispatchSnapshot\(automationDispatches, status/, 'The worker must publish the exact FoxESS-confirmed revision');
assert.match(source, /const dispatchesChanged = updateDispatchScheduleFingerprint\(dispatches\);[\s\S]*?await evaluateLocalAutomations\(null, true\);/, 'The Pi worker must write a changed Smart Dispatch schedule immediately after the Octopus response');
assert.doesNotMatch(source, /Math\.floor\(sMins \/ 15\)|Math\.ceil\(eMins \/ 15\)/, 'Smart Dispatch must no longer use 15-minute rounding');
assert.doesNotMatch(source, /Math\.min\(soc, timeline\[i\]\.finalFdSoc\)/, 'An ordinary Forced Charge SOC must not override Smart Dispatch priority');
assert.match(source, /Smart Dispatch \+ Weekly Charge/, 'The overview must identify Smart Dispatch inside a merged weekly Forced Charge period');
assert.match(source, /function getEffectiveOctopusRefreshInterval\(\)[\s\S]*?window\.linuxRole === 'worker'[\s\S]*?LINUX_WORKER_OCTOPUS_INTERVAL_SECONDS/, 'The Pi worker must detect added and removed dispatches faster than the visible dashboard polling interval');
assert.match(source, /const LINUX_WORKER_OCTOPUS_INTERVAL_SECONDS = 60/, 'The worker must poll conservatively enough to avoid Octopus throttling');
assert.match(source, /let octoRefreshInterval = 300/, 'Visible dashboards must not repeatedly query static Octopus device data every minute');
assert.match(source, /const gqlResult = assertValidOctopusGraphqlResponse[\s\S]*?let dispatches = gqlResult\.plannedDispatches \|\| \[\]/, 'GraphQL errors must be rejected before dispatch state can be replaced');
assert.match(source, /if \(workerOnlyQuery\)[\s\S]*?startAutoRefreshTimer\(\)[\s\S]*?return;/, 'The headless worker must skip static device, tariff, and chart requests');
assert.match(source, /refreshTimerId === null[\s\S]*?loadAutomations\(0, 0\);[\s\S]*?startAutoRefreshTimer\(\)/, 'A rate-limited worker boot must retain its retry loop');
assert.match(source, /document\.addEventListener\('visibilitychange'[\s\S]*?refreshLinuxDashboardAfterResume/, 'A resumed iPhone dashboard must immediately refresh its Octopus and FoxESS state');
assert.match(source, /window\.addEventListener\('pageshow', refreshLinuxDashboardAfterResume\)/, 'A restored iOS page must immediately refresh its scheduler state');
assert.match(source, /if \(!window\.linuxRuntime \|\| window\.linuxRole === 'worker' \|\| !activeCredentials\)/, 'Pi dashboard resume handling must not affect the standalone HTML edition');
assert.match(source, /async function fetchJson/);
assert.match(source, /dispatchActiveNow/, 'Auto-Resume must not cancel an active Smart Dispatch');
assert.match(source, /if \(isAutoPrice && window\.importRates\?\.length\)/, 'Target-price charging must use import rates');
assert.match(source, /if \(isAutoExport && window\.exportRates\?\.length\)/, 'Price-based discharging must run independently and use export rates');
assert.match(source, /getWeeklyForcedDischargePeriods/, 'Smart Discharging must support a weekly schedule');
assert.match(source, /pauseDischargeDuringDispatch/, 'Smart Discharging must provide explicit Smart Dispatch conflict protection');
assert.match(source, /disableForcedChargeDuringDischarge/, 'Smart Discharging must provide explicit Forced Charge conflict protection');
assert.match(source, /label: 'Import tariff'/, 'The import chart must label the import tariff');
assert.match(source, /label: 'Export tariff'/, 'The export chart must label the export tariff');
assert.match(source, /data: exportDataPoints/, 'The price chart must plot export rates independently');
assert.match(source, /getElementById\('importPriceChart'\)/, 'The import tariff must use its own chart');
assert.match(source, /getElementById\('exportPriceChart'\)/, 'The export tariff must use its own chart');
assert.match(source, /window\.linuxRole === 'worker'/, 'Only the Raspberry Pi worker may run unattended actions');
assert.match(source, /if \(!btn && !canRunAutomaticActions\(\)\) return false/, 'LAN dashboards must not duplicate unattended schedule writes');
assert.match(source, /if \(isCurrentlyUpdatingMode\) \{[\s\S]*?pendingAutomationEvaluation = true;/, 'A dispatch refresh during a FoxESS write must queue the newest automation schedule');
assert.match(extractFunction('finishFoxScheduleUpdate'), /setTimeout\([\s\S]*?evaluateLocalAutomations\(null, true\)/, 'A queued automation schedule must run as soon as the current FoxESS write completes');
assert.match(source, /gasUrl: '\/api\/foxess'/, 'Raspberry Pi credentials must use the local FoxESS relay');
assert.match(source, /scheduleFetchButton\.style\.display = hideManualFetch \? 'none' : ''/, 'Live WS must hide the redundant scheduler Fetch Now button');
assert.match(source, /async function setLiveWsPolicy\(policy\)/, 'The Mobile and LAN dashboard must support all three Live WS policies');
assert.match(source, /Live WS disabled in Configuration · official REST only/, 'The client must explain when the native Pi toggle disables Live WS');
assert.match(source, /getEffectiveFoxWorkMode\(window\.baseFoxWorkMode \|\| localWorkModeState\)/, 'Live WS SOC updates must refresh the Current Device Mode card');
assert.match(source, /window\.activeFoxGroups = data\.result\.groups\.filter\(isActiveFoxSchedule\);[\s\S]*?updateModeBadge\(localWorkModeState, window\.lastFoxTelemetry\?\.SoC \?\? null\);/, 'A refreshed scheduler must update Current Device Mode even if the following REST mode request times out');

const capturedChartConfigs = [];
const chartElements = {
  importPriceChart: { style: {}, getContext: () => ({ canvas: 'import' }) },
  exportPriceChart: { style: {}, getContext: () => ({ canvas: 'export' }) },
  'import-chart-empty': { style: {} },
  'export-chart-empty': { style: {} }
};
const drawPriceCharts = new Function('window', 'document', 'Chart', `
  let importPriceChartInst = null;
  let exportPriceChartInst = null;
  const octopusTariffPromise = null, octopusTariffProblem = false;
  ${extractFunction('getRateAtTime')}
  ${extractFunction('drawPriceCharts')}
  return drawPriceCharts;
`)(
  {
    importRates: [{ valid_from: '2000-01-01T00:00:00Z', valid_to: '2100-01-01T00:00:00Z', value_inc_vat: 7.5 }],
    exportRates: [{ valid_from: '2022-02-01T00:00:00Z', valid_to: null, value_inc_vat: 4.1 }]
  },
  {
    documentElement: { getAttribute: () => 'light' },
    getElementById: id => {
      assert.ok(chartElements[id], `Unexpected chart element ${id}`);
      return chartElements[id];
    }
  },
  class ChartMock {
    constructor(context, config) {
      capturedChartConfigs.push({ context, config });
    }
    destroy() {}
  }
);
drawPriceCharts(30, 7.5, []);
assert.deepEqual(
  capturedChartConfigs.map(chart => chart.config.data.datasets[0].label),
  ['Import tariff', 'Export tariff'],
  'Import and export tariffs must render in separate charts'
);
assert.equal(capturedChartConfigs[0].config.data.datasets[0].data[0], 7.5);
assert.equal(capturedChartConfigs[1].config.data.datasets[0].data[0], 4.1);
assert.equal(chartElements.importPriceChart.style.display, 'block');
assert.equal(chartElements.exportPriceChart.style.display, 'block');
assert.equal(chartElements['export-chart-empty'].style.display, 'none');

console.log('Scheduler, storage, timer, and request-safety checks passed.');
