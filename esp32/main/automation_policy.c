// Copyright (C) 2026 SCKC. SPDX-License-Identifier: GPL-3.0-or-later
#include "automation_policy.h"
#include "schedule_policy.h"
#include <math.h>
#include <stdbool.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
static double number(const cJSON *o, const char *k, double fallback) {
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(o, k);
    return cJSON_IsNumber(v) && isfinite(v->valuedouble) ? v->valuedouble : fallback;
}
static bool flag(const cJSON *o, const char *k) { return cJSON_IsTrue(cJSON_GetObjectItemCaseSensitive(o, k)); }
// A saved rule below this floor can spend the whole daily allowance on REST polling.
int sc_foxess_poll_seconds(const cJSON *rules) {
    int seconds = (int)number(rules, "foxess_seconds", SC_FOXESS_MIN_POLL_SECONDS);
    if (seconds < SC_FOXESS_MIN_POLL_SECONDS) seconds = SC_FOXESS_MIN_POLL_SECONDS;
    if (seconds > 3600) seconds = 3600;
    return seconds;
}
bool sc_rules_use_cutoff_backup(const cJSON *rules) {
    const cJSON *mode = cJSON_GetObjectItemCaseSensitive(rules, "charge_cutoff_mode");
    return !mode || (cJSON_IsString(mode) && !strcmp(mode->valuestring, "Backup"));
}

cJSON *sc_rules_default(void) {
    return cJSON_Parse(
        "{\"enabled\":false,\"paused\":false,\"pause_until\":0,\"follow_dispatch\":true,\"charge_price_enabled\":false,"
        "\"charge_price_p\":7,\"discharge_price_enabled\":false,\"discharge_price_p\":30,\"weekly_charge\":false,"
        "\"charge_start\":1410,\"charge_end\":330,\"charge_days\":127,\"weekly_discharge\":false,\"discharge_start\":"
        "960,\"discharge_end\":1140,\"discharge_days\":127,\"target_soc\":80,\"charge_soc_enabled\":false,\"dispatch_soc_enabled\":false,"
        "\"dispatch_soc\":80,\"min_soc\":11,\"power_w\":5000,\"auto_resume\":false,\"octopus_seconds\":60,\"foxess_"
        "seconds\":600,\"history_days\":14,\"history_flash_enabled\":false,\"pause_discharge_dispatch\":true,\"discharge_overrides_charge\":true,"
        "\"rolling_schedule\":false,\"charge_cutoff_mode\":\"Backup\"}");
}
bool sc_rules_valid(const cJSON *o) {
    cJSON *defaults = sc_rules_default();
    if (!cJSON_IsObject(o) || !defaults) {
        cJSON_Delete(defaults);
        return false;
    }
    int fields = cJSON_GetArraySize(defaults) - !cJSON_HasObjectItem(o, "rolling_schedule") -
                 !cJSON_HasObjectItem(o, "charge_cutoff_mode");
    bool valid = cJSON_GetArraySize(o) == fields;
    const cJSON *item;
    cJSON_ArrayForEach(item, o) {
        const cJSON *def = cJSON_GetObjectItemCaseSensitive(defaults, item->string);
        if (cJSON_IsString(def)) {
            if (!cJSON_IsString(item) || (strcmp(item->valuestring, "Backup") && strcmp(item->valuestring, "Standby")))
                valid = false;
        } else if (!def || (cJSON_IsBool(def) ? !cJSON_IsBool(item) : !cJSON_IsNumber(item) || !isfinite(item->valuedouble)))
            valid = false;
        for (const cJSON *other = item->next; other; other = other->next)
            if (!strcmp(item->string, other->string))
                valid = false;
    }
    const char *percent[] = {"target_soc", "dispatch_soc", "min_soc"};
    for (unsigned i = 0; i < 3; i++)
        if (number(o, percent[i], -1) < 10 || number(o, percent[i], 101) > 100 ||
            floor(number(o, percent[i], -1)) != number(o, percent[i], -1))
            valid = false;
    if (number(o, "min_soc", 0) < 11 || number(o, "min_soc", 0) > number(o, "target_soc", 0) || number(o, "min_soc", 0) > number(o, "dispatch_soc", 0))
        valid = false;
    const char *minutes[] = {"charge_start", "charge_end", "discharge_start", "discharge_end"};
    for (unsigned i = 0; i < 4; i++) {
        double n = number(o, minutes[i], -1);
        if (n < 0 || n > 1439 || floor(n) != n)
            valid = false;
    }
    const char *days[] = {"charge_days", "discharge_days"};
    for (unsigned i = 0; i < 2; i++) {
        double n = number(o, days[i], -1);
        if (n < 1 || n > 127 || floor(n) != n)
            valid = false;
    }
    if (number(o, "charge_price_p", -1000) < -100 || number(o, "charge_price_p", 1001) > 1000 ||
        number(o, "discharge_price_p", -1000) < -100 || number(o, "discharge_price_p", 1001) > 1000)
        valid = false;
    if (number(o, "power_w", 0) < 100 || number(o, "power_w", 20001) > 20000 || number(o, "octopus_seconds", 0) < 60 ||
        number(o, "octopus_seconds", 3601) > 3600 || number(o, "foxess_seconds", 0) < SC_FOXESS_MIN_POLL_SECONDS ||
        number(o, "foxess_seconds", 3601) > 3600 || number(o, "history_days", 0) < 1 ||
        number(o, "history_days", 61) > 60 || number(o, "pause_until", -1) < 0)
        valid = false;
    cJSON_Delete(defaults);
    return valid;
}
// Gregorian civil date to UTC, independent of the host timezone.
time_t sc_timestamp(const char *s) {
    // Kraken also returns SQL-style datetimes. Preserve the explicit UTC offset.
    char normalized[64];
    if (!s || strlen(s) < 20 || strlen(s) >= sizeof(normalized)) return 0;
    strcpy(normalized, s);
    if (normalized[10] == ' ') normalized[10] = 'T';
    s = normalized;
    int y, m, d, h, n, sec = 0, count = 0;
    if (!s || sscanf(s, "%4d-%2d-%2dT%2d:%2d:%2d%n", &y, &m, &d, &h, &n, &sec, &count) != 6 || y < 2020 || y > 2100 ||
        m < 1 || m > 12 || d < 1 || d > 31 || h > 23 || h < 0 || n > 59 || n < 0 || sec < 0 || sec > 59)
        return 0;
    const char *tz = s + count;
    if (*tz == '.') {
        tz++;
        if (*tz < '0' || *tz > '9')
            return 0;
        while (*tz >= '0' && *tz <= '9')
            tz++;
    }
    static const int days_in_month[] = {31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31};
    int days = days_in_month[m - 1] + (m == 2 && y % 4 == 0 && (y % 100 != 0 || y % 400 == 0));
    if (d > days)
        return 0;
    int offset = 0;
    if (*tz == 'Z' && !tz[1])
        offset = 0;
    else if ((*tz == '+' || *tz == '-') && strlen(tz) == 6 && tz[3] == ':') {
        int oh, on;
        if (sscanf(tz + 1, "%2d:%2d", &oh, &on) != 2 || oh < 0 || oh > 14 || on < 0 || on > 59)
            return 0;
        offset = (oh * 60 + on) * 60 * (*tz == '+' ? 1 : -1);
    } else
        return 0;
    int adjusted = y - (m <= 2), era = adjusted / 400;
    unsigned yo = adjusted - era * 400;
    unsigned doy = (153 * (m + (m > 2 ? -3 : 9)) + 2) / 5 + d - 1, doe = yo * 365 + yo / 4 - yo / 100 + doy;
    return (time_t)((int64_t)(era * 146097 + (int)doe - 719468) * 86400 + h * 3600 + n * 60 + sec - offset);
}
bool sc_dispatch_valid(const cJSON *rows) {
    if (!cJSON_IsArray(rows) || cJSON_GetArraySize(rows) > 96)
        return false;
    const cJSON *row;
    cJSON_ArrayForEach(row, rows) {
        const cJSON *a = cJSON_GetObjectItemCaseSensitive(row, "startDt"),
                    *b = cJSON_GetObjectItemCaseSensitive(row, "endDt");
        time_t start = cJSON_IsString(a) ? sc_timestamp(a->valuestring) : 0,
               end = cJSON_IsString(b) ? sc_timestamp(b->valuestring) : 0;
        if (!start || end <= start || end - start > 86400)
            return false;
    }
    return true;
}
typedef struct {
    unsigned char mode, soc, priority, source;
} cell_t;
static void fill(cell_t *cells, int start, int end, int mode, int soc, int priority, unsigned source) {
    for (int i = start; i < end; i++)
        if (priority >= cells[i].priority)
            cells[i] = (cell_t){mode, soc, priority, source};
}
static bool same(cell_t a, cell_t b) { return a.mode == b.mode && a.soc == b.soc && a.priority == b.priority; }
static void project(cell_t *cells, time_t start, time_t end, time_t now, int mode, int soc, int priority, unsigned source, bool single_day) {
    if (end <= now || start >= now + 86400 || end <= start)
        return;
    struct tm base;
    localtime_r(&now, &base);
    base.tm_hour = 0;
    base.tm_min = 0;
    base.tm_sec = 0;
    base.tm_isdst = -1;
    for (int day = 0; day <= !single_day; day++) {
        struct tm from = base;
        from.tm_mday += day;
        time_t day_start = mktime(&from);
        struct tm next = from;
        next.tm_mday++;
        next.tm_isdst = -1;
        time_t day_end = mktime(&next);
        time_t a = start > day_start ? start : day_start, b = end < day_end ? end : day_end;
        if (day && b > now + 86400)
            b = now + 86400;
        if (b <= a || b <= now)
            continue;
        struct tm local_a, local_b;
        localtime_r(&a, &local_a);
        localtime_r(&b, &local_b);
        int first = local_a.tm_hour * 60 + local_a.tm_min,
            last = b == day_end ? 1440 : local_b.tm_hour * 60 + local_b.tm_min;
        if (first < last) {
            fill(cells, first, last, mode, soc, priority, source);
        } else {
            // A repeated UK hour can end at an earlier wall-clock minute.
            // Project its actual minutes; never interpret that fold as an overnight day.
            for (time_t instant = a / 60 * 60; instant < b; instant += 60) {
                struct tm local;
                localtime_r(&instant, &local);
                int minute = local.tm_hour * 60 + local.tm_min;
                fill(cells, minute, minute + 1, mode, soc, priority, source);
            }
        }
    }
}
// JavaScript Date chooses the earlier occurrence of a repeated local time and
// advances a nonexistent spring time by the clock gap. Match that civil-time rule.
static time_t civil_time(struct tm *value) {
    struct tm requested = *value, best_local = {0};
    time_t best = 0;
    bool exact = false;
    for (int dst = 0; dst <= 1; dst++) {
        struct tm candidate = requested;
        candidate.tm_isdst = dst;
        time_t epoch = mktime(&candidate);
        struct tm local;
        localtime_r(&epoch, &local);
        bool date = local.tm_year == requested.tm_year && local.tm_mon == requested.tm_mon && local.tm_mday == requested.tm_mday;
        bool matches = date && local.tm_hour == requested.tm_hour && local.tm_min == requested.tm_min;
        bool forward = date && local.tm_hour * 60 + local.tm_min > requested.tm_hour * 60 + requested.tm_min;
        if ((matches && (!exact || epoch < best)) || (!exact && forward && (!best || epoch < best))) {
            best = epoch; best_local = local; exact = matches;
        }
    }
    if (!best) return mktime(value);
    *value = best_local;
    return best;
}
static void weekly_periods(cell_t *cells, const cJSON *rules, const char *prefix, const struct tm *today,
                           int mode, int target) {
    char key[32];
    snprintf(key, sizeof(key), "%s_start", prefix);
    int start = number(rules, key, 0);
    snprintf(key, sizeof(key), "%s_end", prefix);
    int end = number(rules, key, 0);
    snprintf(key, sizeof(key), "%s_days", prefix);
    int days = number(rules, key, 0);
    if (start == end)
        return;
    if (start < end) {
        if (days & (1 << today->tm_wday)) fill(cells, start, end, mode, target, 1, 2);
    } else {
        int previous = (today->tm_wday + 6) % 7;
        if (days & (1 << previous)) fill(cells, 0, end, mode, target, 1, 2);
        if (days & (1 << today->tm_wday)) fill(cells, start, 1440, mode, target, 1, 2);
    }
}
static void priced_periods(cell_t *cells, const cJSON *rates, time_t now, double threshold, bool upper, int mode,
                           int target, bool single_day) {
    // Match the Pi tariff adapter: sample each civil half-hour's effective rate.
    struct tm today; localtime_r(&now, &today);
    for (int minute = 0; minute < 1440; minute += 30) {
        struct tm local = today;
        local.tm_hour = minute / 60; local.tm_min = minute % 60; local.tm_sec = 0; local.tm_isdst = -1;
        time_t start = civil_time(&local), end = start + 1800;
        if (end <= now) continue;
        const cJSON *row;
        cJSON_ArrayForEach(row, rates) {
            time_t a = number(row, "start", 0), b = number(row, "end", 0);
            if (a <= 0 || start < a || start >= b) continue;
            double value = number(row, "value", NAN);
            if (isfinite(value) && !(upper ? value < threshold : value > threshold))
                project(cells, start, end, now, mode, target, 1, 1, single_day);
            break;
        }
    }
}
cJSON *sc_automation_plan(const cJSON *rules, const cJSON *dispatches, const cJSON *imports, const cJSON *exports,
                          const cJSON *manual, time_t now, double soc) {
    sc_resume_state_t memory = {0};
    return sc_automation_plan_stateful(rules, dispatches, imports, exports, manual, now, soc, &memory);
}
static time_t weekly_until(const cJSON *rules, const struct tm *today, time_t now) {
    struct tm end = *today;
    int a = number(rules, "charge_start", 0), z = number(rules, "charge_end", 0);
    int minute = today->tm_hour * 60 + today->tm_min;
    end.tm_hour = z / 60; end.tm_min = z % 60; end.tm_sec = 0; end.tm_isdst = -1;
    if (a > z && minute >= a) end.tm_mday++;
    time_t until = civil_time(&end);
    return until > now ? until : now;
}
static void suppress(cell_t *cells, const sc_resume_state_t *memory, const struct tm *today) {
    if (!memory || !memory->source) return;
    for (int i = 0; i < 1440; i++) {
        struct tm at = *today;
        at.tm_hour = i / 60; at.tm_min = i % 60; at.tm_sec = 0; at.tm_isdst = -1;
        if (cells[i].mode == 1 && cells[i].source == memory->source && civil_time(&at) < memory->until)
            cells[i] = (cell_t){0};
    }
}
cJSON *sc_automation_plan_stateful(const cJSON *rules, const cJSON *dispatches, const cJSON *imports, const cJSON *exports,
                          const cJSON *manual, time_t now, double soc, sc_resume_state_t *memory) {
    return sc_automation_plan_with_one_off(rules, dispatches, imports, exports, manual, NULL, now, soc, memory, true);
}
static cell_t *build_cells(const cJSON *rules, const cJSON *dispatches, const cJSON *imports,
                           const cJSON *exports, const cJSON *manual, const cJSON *one_off,
                           time_t now, time_t active_at, double soc, sc_resume_state_t *memory, bool rolling,
                           bool cutoff_backup) {
    cell_t *cells = calloc(1440, sizeof(*cells));
    if (!cells)
        return NULL;
    struct tm today;
    localtime_r(&now, &today);
    int current = today.tm_hour * 60 + today.tm_min;
    bool auto_resume = flag(rules, "auto_resume") && !cutoff_backup;
    if (memory && (now >= memory->until || !auto_resume)) *memory = (sc_resume_state_t){0};
    if (flag(rules, "charge_price_enabled"))
        priced_periods(cells, imports, now, number(rules, "charge_price_p", 7), false, 1,
                       (flag(rules, "charge_soc_enabled") ? number(rules, "target_soc", 80) : 100), rolling);
    suppress(cells, memory, &today);
    if (flag(rules, "weekly_charge"))
        weekly_periods(cells, rules, "charge", &today, 1, (flag(rules, "charge_soc_enabled") ? number(rules, "target_soc", 80) : 100));
    suppress(cells, memory, &today);
    // A manual period is temporary, and Smart Dispatch still has priority.
    time_t expires = number(manual, "expires", 0);
    if (expires > now) {
        int a = number(manual, "start", -1), b = number(manual, "end", -1), mode = number(manual, "mode", 0);
        if (a >= 0 && a < 1440 && b >= 0 && b < 1440 && a != b && mode >= 0 && mode <= 2) {
            if (rolling && mode == 0) mode = 3;
            int target = mode == 2 ? number(rules, "min_soc", 11) :
                         flag(rules, "charge_soc_enabled") ? number(rules, "target_soc", 80) : 100;
            struct tm expiry_day;
            localtime_r(&expires, &expiry_day);
            bool expires_today = expiry_day.tm_year == today.tm_year && expiry_day.tm_yday == today.tm_yday;
            if (a < b) {
                if (!rolling || expires_today) fill(cells, a, b, mode, target, 2, 4);
            } else {
                if (!rolling || !expires_today) fill(cells, a, 1440, mode, target, 2, 4);
                if (!rolling || expires_today) fill(cells, 0, b, mode, target, 2, 4);
            }
        }
    }
    const cJSON *row;
    cJSON_ArrayForEach(row, one_off) {
        time_t start = number(row, "start", 0), end = number(row, "end", 0);
        if (start > 0 && start <= active_at && now < end) {
            project(cells, start, end, now, 1,
                    flag(rules, "charge_soc_enabled") ? number(rules, "target_soc", 80) : 100, 3, 16, rolling);
        }
    }
    if (flag(rules, "follow_dispatch"))
        cJSON_ArrayForEach(row, dispatches) {
            time_t start = sc_timestamp(cJSON_GetObjectItemCaseSensitive(row, "startDt")->valuestring),
                   end = sc_timestamp(cJSON_GetObjectItemCaseSensitive(row, "endDt")->valuestring);
            start = (start / 1800) * 1800;
            end = ((end + 1799) / 1800) * 1800;
            if (end <= now || start > now + 86400)
                continue;
            project(cells, start, end, now, 1,
                    flag(rules, "dispatch_soc_enabled") ? number(rules, "dispatch_soc", 100) : 100, 4, 8, rolling);
        }
    // Match the Pi resolver: discharging replaces ordinary charging by default,
    // while the two explicit safeguard preferences control charge conflicts.
    cell_t *discharge = calloc(1440, sizeof(*discharge));
    if (!discharge) { free(cells); return NULL; }
    if (flag(rules, "weekly_discharge"))
        weekly_periods(discharge, rules, "discharge", &today, 2, number(rules, "min_soc", 11));
    if (flag(rules, "discharge_price_enabled"))
        priced_periods(discharge, exports, now, number(rules, "discharge_price_p", 30), true, 2, number(rules, "min_soc", 11), rolling);
    for (int i = 0; i < 1440; i++) if (discharge[i].mode && cells[i].priority != 2 && cells[i].priority != 3) {
        bool protect = cells[i].mode == 1 &&
            ((cells[i].priority == 4 && flag(rules, "pause_discharge_dispatch")) || !flag(rules, "discharge_overrides_charge"));
        if (!protect) cells[i] = discharge[i];
    }
    free(discharge);
    // Completion remains suppressed when SOC falls, until the original source ends.
    // A Smart Dispatch is never fulfilled by Auto-Resume.
    if (memory && auto_resume && isfinite(soc) && cells[current].mode == 1 &&
        (cells[current].source == 1 || cells[current].source == 2) && soc >= cells[current].soc) {
        cell_t active = cells[current];
        int end = current + 1;
        while (end < 1440 && same(cells[end], active)) end++;
        struct tm until = today;
        until.tm_hour = end / 60; until.tm_min = end % 60; until.tm_sec = 0; until.tm_isdst = -1;
        memory->source = active.source;
        memory->until = active.source == 2 ? weekly_until(rules, &today, now) : civil_time(&until);
        suppress(cells, memory, &today);
    }
    if (rolling)
        for (int minute = 0; minute < 1440; minute++)
            if (!cells[minute].mode || cells[minute].mode == 3) {
                cells[minute].mode = 3;
                cells[minute].soc = 0;
            }
    return cells;
}

static cJSON *make_groups(const cell_t *cells, const cJSON *rules, bool cutoff_backup) {
    cJSON *all = cJSON_CreateArray();
    if (!all) return NULL;
    for (int from = 0; from < 1440;) {
        int end = from + 1;
        while (end < 1440 && cells[from].mode == cells[end].mode && cells[from].soc == cells[end].soc)
            end++;
        cell_t cell = cells[from];
        for (int i = from + 1; i < end; i++)
            if (cells[i].priority > cell.priority)
                cell.priority = cells[i].priority;
        if (cell.mode) {
            cJSON *g = cJSON_CreateObject();
            bool complete = g && cJSON_AddNumberToObject(g, "enable", 1) &&
                            cJSON_AddNumberToObject(g, "startHour", from / 60) &&
                            cJSON_AddNumberToObject(g, "startMinute", from % 60) &&
                            cJSON_AddNumberToObject(g, "endHour", end == 1440 ? 23 : end / 60) &&
                            cJSON_AddNumberToObject(g, "endMinute", end == 1440 ? 59 : end % 60) &&
                            cJSON_AddStringToObject(g, "workMode",
                                cell.mode == 3 ? "SelfUse" : cell.mode == 1 ? "ForceCharge" : "ForceDischarge");
            if (complete && cell.mode != 3) {
                cJSON *extra = cJSON_AddObjectToObject(g, "extraParam");
                complete = extra &&
                           cJSON_AddNumberToObject(extra, "minSocOnGrid", number(rules, "min_soc", 11)) &&
                           cJSON_AddNumberToObject(extra, "fdPwr", number(rules, "power_w", 5000)) &&
                           cJSON_AddNumberToObject(extra, "fdSoc", cell.soc);
                if (complete && cell.mode == 1 && cutoff_backup)
                    complete = cJSON_AddStringToObject(extra, "secondWorkMode", "Backup") != NULL;
            }
            if (!complete || !cJSON_AddNumberToObject(g, "priority", cell.priority) || !cJSON_AddItemToArray(all, g)) {
                cJSON_Delete(g);
                cJSON_Delete(all);
                return NULL;
            }
        }
        from = end;
    }
    return all;
}

static int group_start(const cJSON *group) {
    return number(group, "startHour", 0) * 60 + number(group, "startMinute", 0);
}

static int group_end(const cJSON *group) {
    int end = number(group, "endHour", 0) * 60 + number(group, "endMinute", 0);
    return end == 1439 ? 1440 : end;
}

static bool append_programmed(cJSON *groups, const cJSON *row, int start) {
    cJSON *copy = cJSON_Duplicate(row, true);
    if (!copy) return false;
    cJSON_DeleteItemFromObjectCaseSensitive(copy, "priority");
    cJSON_DeleteItemFromObjectCaseSensitive(copy, "end_at");
    cJSON_DeleteItemFromObjectCaseSensitive(copy, "programmed_start");
    cJSON_SetNumberValue(cJSON_GetObjectItemCaseSensitive(copy, "startHour"), (start / 60));
    cJSON_SetNumberValue(cJSON_GetObjectItemCaseSensitive(copy, "startMinute"), (start % 60));
    if (cJSON_AddItemToArray(groups, copy)) return true;
    cJSON_Delete(copy);
    return false;
}

static bool plan_matches_group(const cJSON *wanted, const cJSON *actual, int start);

static time_t end_of_group(const struct tm *day, int end) {
    struct tm local = *day;
    local.tm_mday += end / 1440;
    local.tm_hour = end % 1440 / 60;
    local.tm_min = end % 60;
    local.tm_sec = 0;
    local.tm_isdst = -1;
    time_t first = civil_time(&local);
    // The schedule applies during both occurrences of a repeated clock hour.
    struct tm then, repeat;
    localtime_r(&first, &then);
    time_t second = first + 3600;
    localtime_r(&second, &repeat);
    return repeat.tm_yday == then.tm_yday && repeat.tm_hour == then.tm_hour &&
           repeat.tm_min == then.tm_min ? second : first;
}

static bool select_rolling(cJSON *out, cJSON *groups, cJSON *today_rows, const cJSON *tomorrow_rows,
                           const struct tm *today, time_t now) {
    int current = today->tm_hour * 60 + today->tm_min;
    time_t midnight = end_of_group(today, 1440), boundary = midnight;
    int upcoming = 0, tomorrow_end = 0, next_count = 0;
    const cJSON *next_day[5];
    cJSON *row;
    cJSON_ArrayForEach(row, today_rows) {
        time_t end = end_of_group(today, group_end(row));
        if (end > now && end < boundary) boundary = end;
        if (!cJSON_AddNumberToObject(row, "end_at", end)) return false;
        if (end > now) upcoming++;
    }
    // Tomorrow is safe to pre-arm once those clock times have passed today,
    // including any repeated occurrence on a clock-change day.
    cJSON_ArrayForEach(row, tomorrow_rows) {
        int end = group_end(row);
        if (upcoming + next_count >= 5 || end > current || end_of_group(today, end) > now) break;
        next_day[next_count++] = row;
        tomorrow_end = end;
    }
    cJSON_ArrayForEach(row, today_rows) {
        if (number(row, "end_at", 0) <= now || cJSON_GetArraySize(groups) == 5) continue;
        int start = group_start(row);
        // Only a wall-clock range that has already elapsed can be reused.
        if (start < tomorrow_end) start = tomorrow_end;
        if (!append_programmed(groups, row, start) ||
            !cJSON_AddNumberToObject(row, "programmed_start", start)) return false;
        upcoming--;
    }
    for (int i = 0; i < next_count; i++)
        if (!append_programmed(groups, next_day[i], group_start(next_day[i]))) return false;
    const cJSON *midnight_row = cJSON_GetArrayItem(tomorrow_rows, 0), *selected;
    bool midnight_preloaded = false;
    cJSON_ArrayForEach(selected, groups)
        if (plan_matches_group(midnight_row, selected, 0)) midnight_preloaded = true;
    return cJSON_AddBoolToObject(out, "partial", upcoming > 0) &&
           cJSON_AddNumberToObject(out, "boundary", boundary) &&
           cJSON_AddBoolToObject(out, "midnight_preloaded", midnight_preloaded) &&
           cJSON_AddNumberToObject(out, "day_ends_at", midnight);
}

cJSON *sc_automation_plan_with_one_off(const cJSON *rules, const cJSON *dispatches, const cJSON *imports,
                          const cJSON *exports, const cJSON *manual, const cJSON *one_off, time_t now, double soc,
                          sc_resume_state_t *memory, bool backup_supported) {
    if (!sc_rules_valid(rules) || !sc_dispatch_valid(dispatches)) return NULL;
    bool rolling = flag(rules, "rolling_schedule");
    bool cutoff_backup = backup_supported && sc_rules_use_cutoff_backup(rules);
    cell_t *cells = build_cells(rules, dispatches, imports, exports, manual, one_off, now, now, soc, memory, rolling, cutoff_backup);
    if (!cells) return NULL;
    cJSON *all = make_groups(cells, rules, cutoff_backup);
    free(cells);
    cJSON *out = cJSON_CreateObject(), *groups = cJSON_CreateArray(), *tomorrow_rows = NULL;
    if (!out || !all || !groups) goto allocation_failed;
    struct tm today;
    localtime_r(&now, &today);
    int current = today.tm_hour * 60 + today.tm_min;
    if (rolling) {
        sc_resume_state_t preview = memory ? *memory : (sc_resume_state_t){0};
        cells = build_cells(rules, dispatches, imports, exports, manual, one_off, end_of_group(&today, 1440),
                            now, NAN, &preview, true, cutoff_backup);
        if (!cells) goto allocation_failed;
        tomorrow_rows = make_groups(cells, rules, cutoff_backup);
        free(cells);
        if (!tomorrow_rows || !select_rolling(out, groups, all, tomorrow_rows, &today, now) ||
            !cJSON_AddItemToObject(out, "day_plan", all)) goto allocation_failed;
        all = NULL;
        if (!cJSON_AddItemToObject(out, "groups", groups)) goto allocation_failed;
        cJSON_Delete(tomorrow_rows);
        return out;
    }
    int total = cJSON_GetArraySize(all), dispatch_count = 0;
    const cJSON *row;
    cJSON_ArrayForEach(row, all)
        if (number(row, "priority", 0) == 4) dispatch_count++;
    // Smart Dispatch first, then one-off, manual, and ordinary periods.
    for (int priority = 4; priority >= 1; priority--)
        for (int pass = 0; pass < 1440; pass++) {
            int at = (current + pass) % 1440;
            const cJSON *g;
            cJSON_ArrayForEach(g, all) {
                int a = group_start(g), b = group_end(g);
                if ((pass > 0 && a <= current && current < b) || number(g, "priority", 0) != priority ||
                    !(pass == 0 ? (a <= current && current < b) : a == at) || cJSON_GetArraySize(groups) >= 5)
                    continue;
                if (!append_programmed(groups, g, a)) goto allocation_failed;
            }
        }
    if (!cJSON_AddItemToObject(out, "groups", groups))
        goto allocation_failed;
    groups = NULL;
    if (!cJSON_AddBoolToObject(out, "partial", total > 5) ||
        !cJSON_AddBoolToObject(out, "dispatch_capacity_exceeded", dispatch_count > 5) ||
        !cJSON_AddNumberToObject(out, "total_periods", total))
        goto allocation_failed;
    cJSON_Delete(all);
    return out;
allocation_failed:
    cJSON_Delete(out);
    cJSON_Delete(all);
    cJSON_Delete(groups);
    cJSON_Delete(tomorrow_rows);
    return NULL;
}
static int param(const cJSON *g, const char *key) {
    const cJSON *v = cJSON_GetObjectItemCaseSensitive(cJSON_GetObjectItemCaseSensitive(g, "extraParam"), key);
    if (!cJSON_IsNumber(v))
        v = cJSON_GetObjectItemCaseSensitive(g, key);
    return cJSON_IsNumber(v) ? v->valueint : -1;
}
static bool explicit_schedule_group(const cJSON *group) {
    const cJSON *remain = cJSON_GetObjectItemCaseSensitive(group, "isRemainMode");
    if (!remain) remain = cJSON_GetObjectItemCaseSensitive(cJSON_GetObjectItemCaseSensitive(group, "extraParam"), "isRemainMode");
    return sc_schedule_group_enabled(group) && !cJSON_IsTrue(remain) &&
           !(cJSON_IsNumber(remain) && remain->valueint == 1) &&
           !(cJSON_IsString(remain) && (!strcmp(remain->valuestring, "1") || !strcmp(remain->valuestring, "true")));
}

static bool plan_matches_group(const cJSON *wanted, const cJSON *actual, int start) {
    const cJSON *mode = cJSON_GetObjectItemCaseSensitive(wanted, "workMode");
    const cJSON *other = cJSON_GetObjectItemCaseSensitive(actual, "workMode");
    if (!explicit_schedule_group(actual) || !cJSON_IsString(mode) || !cJSON_IsString(other) ||
        strcmp(mode->valuestring, other->valuestring)) return false;
    const char *times[] = {"startHour", "startMinute", "endHour", "endMinute"};
    int expected[] = {start / 60, start % 60, number(wanted, "endHour", -1), number(wanted, "endMinute", -1)};
    for (unsigned i = 0; i < sizeof(times) / sizeof(*times); i++)
        if (expected[i] < 0 || number(actual, times[i], -2) != expected[i]) return false;
    const char *params[] = {"fdSoc", "minSocOnGrid", "fdPwr"};
    for (unsigned i = 0; i < sizeof(params) / sizeof(*params); i++) {
        int value = param(wanted, params[i]);
        if (value != param(actual, params[i]) && (value != -1 || strcmp(mode->valuestring, "SelfUse")))
            return false;
    }
    const char *after_cutoff = sc_schedule_after_cutoff_mode(wanted);
    if (!strcmp(mode->valuestring, "ForceCharge")) {
        const char *actual_mode = sc_schedule_after_cutoff_mode(actual);
        // With isDefault:false, omitting secondWorkMode turns the second mode off.
        if (strcmp(after_cutoff ? after_cutoff : "Standby", actual_mode ? actual_mode : "Standby")) return false;
    }
    return true;
}

bool sc_plan_group_programmed(const cJSON *wanted, const cJSON *actual, int start) {
    const cJSON *row;
    cJSON_ArrayForEach(row, actual)
        if (plan_matches_group(wanted, row, start)) return true;
    return false;
}

bool sc_plan_matches(const cJSON *wanted, const cJSON *actual) {
    if (!cJSON_IsArray(wanted) || !cJSON_IsArray(actual))
        return false;
    int active = 0;
    const cJSON *g;
    cJSON_ArrayForEach(g, actual) if (explicit_schedule_group(g)) active++;
    if (active != cJSON_GetArraySize(wanted))
        return false;
    cJSON_ArrayForEach(g, wanted)
        if (!sc_plan_group_programmed(g, actual, group_start(g))) return false;
    return true;
}
