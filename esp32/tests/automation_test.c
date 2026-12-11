// Copyright (C) 2026 SCKC. SPDX-License-Identifier: GPL-3.0-or-later
#include <assert.h>
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "automation_policy.h"
#include "schedule_policy.h"
static void boolean(cJSON *o,const char *key,bool value){cJSON_SetBoolValue(cJSON_GetObjectItemCaseSensitive(o,key),value);}
static void number(cJSON *o,const char *key,int value){cJSON_SetNumberValue(cJSON_GetObjectItemCaseSensitive(o,key),value);}
static const cJSON *groups(const cJSON *plan){return cJSON_GetObjectItemCaseSensitive(plan,"groups");}
static const cJSON *at(const cJSON *plan,int minute){const cJSON *g;cJSON_ArrayForEach(g,groups(plan)){int a=cJSON_GetObjectItem(g,"startHour")->valueint*60+cJSON_GetObjectItem(g,"startMinute")->valueint,b=cJSON_GetObjectItem(g,"endHour")->valueint*60+cJSON_GetObjectItem(g,"endMinute")->valueint;if(b==1439)b=1440;if(minute>=a&&minute<b)return g;}return NULL;}
static int target(const cJSON *g){return cJSON_GetObjectItem(cJSON_GetObjectItem(g,"extraParam"),"fdSoc")->valueint;}
static long allocation_index,fail_at;
static void *fault_malloc(size_t size){if(++allocation_index==fail_at)return NULL;return malloc(size);}
static void fault_free(void *value){free(value);}
static void charge_cutoff_backup_test(void) {
    cJSON *rules = sc_rules_default(), *empty = cJSON_CreateArray();
    assert(sc_rules_use_cutoff_backup(rules));
    cJSON *cutoff_mode = cJSON_GetObjectItem(rules, "charge_cutoff_mode");
    cJSON_SetValuestring(cutoff_mode, "SelfUse");
    assert(!sc_rules_valid(rules));
    cJSON_SetValuestring(cutoff_mode, "Backup");
    boolean(rules, "weekly_charge", true);
    boolean(rules, "charge_soc_enabled", true);
    boolean(rules, "auto_resume", true);
    boolean(rules, "rolling_schedule", true);
    sc_resume_state_t memory = {0};
    time_t now = sc_timestamp("2026-12-01T02:15:00Z");
    cJSON *plan = sc_automation_plan_stateful(rules, empty, empty, empty, NULL, now, 80, &memory);
    const cJSON *charge = at(plan, 135);
    assert(charge && !strcmp(sc_schedule_after_cutoff_mode(charge), "Backup") && !memory.source);
    assert(!sc_schedule_after_cutoff_mode(at(plan, 330)));
    assert(sc_plan_matches(groups(plan), groups(plan)));

    cJSON *readback = cJSON_Duplicate(groups(plan), true);
    cJSON *row = cJSON_GetArrayItem(readback, 0);
    cJSON *params = cJSON_GetObjectItemCaseSensitive(row, "extraParam");
    cJSON_SetValuestring(cJSON_GetObjectItemCaseSensitive(params, "secondWorkMode"), "Standby");
    assert(!sc_plan_matches(groups(plan), readback));
    cJSON_DeleteItemFromObjectCaseSensitive(params, "secondWorkMode");
    assert(!sc_plan_matches(groups(plan), readback));
    cJSON_AddStringToObject(row, "secondWorkMode", "Backup");
    assert(sc_plan_matches(groups(plan), readback));
    cJSON_Delete(readback);

    cJSON_SetValuestring(cutoff_mode, "Standby");
    assert(sc_rules_valid(rules) && !sc_rules_use_cutoff_backup(rules));
    cJSON *standby = sc_automation_plan(rules, empty, empty, empty, NULL, now, 40);
    assert(!sc_schedule_after_cutoff_mode(at(standby, 135)));
    assert(sc_plan_matches(groups(standby), groups(standby)) && !sc_plan_matches(groups(standby), groups(plan)));
    cJSON_Delete(standby);
    cJSON_Delete(plan);

    cJSON *result = cJSON_Parse("{\"properties\":{\"secondworkmode\":{\"enumList\":[\"SelfUse\",\"Backup\"]}}}");
    assert(sc_schedule_reports_charge_cutoff_backup(result));
    cJSON_Delete(result);
    result = cJSON_Parse("{\"properties\":{\"workMode\":{\"enumList\":[\"Backup\"]}}}");
    assert(!sc_schedule_reports_charge_cutoff_backup(result));
    cJSON_Delete(result);
    result = cJSON_Parse("{\"groups\":[{\"workMode\":\"ForceCharge\",\"extraParam\":{\"secondWorkMode\":\"Backup\"}}]}");
    assert(sc_schedule_reports_charge_cutoff_backup(result));
    cJSON_Delete(result);
    cJSON_Delete(empty);
    cJSON_Delete(rules);
    puts("Charge cut-off Backup: ordinary window retained, exact readback and device capabilities passed.");
}
static void rolling_plan_test(void) {
    cJSON *rules = sc_rules_default(), *empty = cJSON_CreateArray();
    boolean(rules, "rolling_schedule", true);
    boolean(rules, "weekly_charge", true);
    time_t now = sc_timestamp("2026-12-01T09:45:00Z");
    cJSON *plan = sc_automation_plan(rules, empty, empty, empty, NULL, now, NAN);
    const cJSON *rows = cJSON_GetObjectItem(plan, "day_plan");
    assert(cJSON_GetArraySize(rows) == 3 && !strcmp(cJSON_GetObjectItem(at(plan, 600), "workMode")->valuestring, "SelfUse"));
    assert(at(plan, 0) && at(plan, 1439) && cJSON_IsTrue(cJSON_GetObjectItem(plan, "midnight_preloaded")));
    cJSON *actual = cJSON_Duplicate(groups(plan), true);
    cJSON *remaining_mode = cJSON_Parse("{\"isRemainMode\":true,\"workMode\":\"SelfUse\",\"startHour\":0,\"startMinute\":0,\"endHour\":23,\"endMinute\":59}");
    cJSON_AddItemToArray(actual, remaining_mode);
    assert(sc_plan_matches(groups(plan), actual));
    assert(!sc_plan_group_programmed(remaining_mode, actual, 0));
    cJSON_Delete(actual);
    cJSON_Delete(plan);

    cJSON *dispatch = cJSON_Parse(
        "[{\"startDt\":\"2026-12-01T12:11:00Z\",\"endDt\":\"2026-12-01T12:53:00Z\"},"
         "{\"startDt\":\"2026-12-01T16:08:00Z\",\"endDt\":\"2026-12-01T16:49:00Z\"}]");
    plan = sc_automation_plan(rules, dispatch, empty, empty, NULL, now, NAN);
    assert(cJSON_GetArraySize(cJSON_GetObjectItem(plan, "day_plan")) == 7);
    assert(cJSON_GetArraySize(groups(plan)) == 5 && cJSON_IsTrue(cJSON_GetObjectItem(plan, "partial")));
    assert(!at(plan, 1410) && target(at(plan, 720)) == 100 && target(at(plan, 960)) == 100);
    cJSON_Delete(plan);
    now = sc_timestamp("2026-12-01T12:00:00Z");
    plan = sc_automation_plan(rules, dispatch, empty, empty, NULL, now, 100);
    assert(cJSON_GetArraySize(groups(plan)) == 5 && !cJSON_IsTrue(cJSON_GetObjectItem(plan, "partial")));
    assert(at(plan, 1410) && target(at(plan, 720)) == 100);
    cJSON_Delete(plan);
    cJSON_Delete(dispatch);

    boolean(rules, "dispatch_soc_enabled", true);
    number(rules, "dispatch_soc", 90);
    dispatch = cJSON_Parse("[{\"startDt\":\"2026-12-01T22:45:00Z\",\"endDt\":\"2026-12-02T00:35:00Z\"}]");
    now = sc_timestamp("2026-12-01T22:00:00Z");
    plan = sc_automation_plan(rules, dispatch, empty, empty, NULL, now, NAN);
    assert(cJSON_IsTrue(cJSON_GetObjectItem(plan, "midnight_preloaded")));
    assert(target(at(plan, 0)) == 90 && target(at(plan, 59)) == 90 && target(at(plan, 60)) == 100);
    assert(target(at(plan, 1350)) == 90 && target(at(plan, 1439)) == 90);
    cJSON_Delete(plan);
    now = sc_timestamp("2026-12-02T00:00:00Z");
    plan = sc_automation_plan(rules, dispatch, empty, empty, NULL, now, NAN);
    assert(target(at(plan, 0)) == 90 && target(at(plan, 60)) == 100);
    assert(!strcmp(cJSON_GetObjectItem(at(plan, 1350), "workMode")->valuestring, "SelfUse"));
    cJSON_Delete(plan);
    cJSON_Delete(dispatch);

    boolean(rules, "weekly_charge", false);
    cJSON *one_off = cJSON_CreateArray(), *slot = cJSON_CreateObject();
    now = sc_timestamp("2026-12-01T23:45:00Z");
    cJSON_AddNumberToObject(slot, "start", now - 900);
    cJSON_AddNumberToObject(slot, "end", now + 2700);
    cJSON_AddItemToArray(one_off, slot);
    sc_resume_state_t memory = {0};
    plan = sc_automation_plan_with_one_off(rules, empty, empty, empty, NULL, one_off, now, NAN, &memory, true);
    assert(cJSON_IsTrue(cJSON_GetObjectItem(plan, "midnight_preloaded")));
    assert(target(at(plan, 0)) == 100 && target(at(plan, 1439)) == 100);
    cJSON_Delete(plan);
    cJSON_Delete(one_off);

    cJSON *manual = cJSON_CreateObject();
    cJSON_AddNumberToObject(manual, "mode", 2);
    cJSON_AddNumberToObject(manual, "start", 1380);
    cJSON_AddNumberToObject(manual, "end", 60);
    cJSON_AddNumberToObject(manual, "expires", sc_timestamp("2026-12-02T01:00:00Z"));
    plan = sc_automation_plan(rules, empty, empty, empty, manual, sc_timestamp("2026-12-02T00:30:00Z"), NAN);
    assert(!strcmp(cJSON_GetObjectItem(at(plan, 30), "workMode")->valuestring, "ForceDischarge"));
    assert(!strcmp(cJSON_GetObjectItem(at(plan, 1410), "workMode")->valuestring, "SelfUse"));
    cJSON_Delete(plan);
    cJSON_Delete(manual);
    cJSON_Delete(empty);
    cJSON_Delete(rules);
    puts("Rolling schedule: complete UK day, readback flags, dispatch insertion, refill and midnight preloading passed.");
}
int main(void){
 setenv("TZ","GMT0BST,M3.5.0/1,M10.5.0",1);tzset();
 charge_cutoff_backup_test();
 rolling_plan_test();
 assert(sc_timestamp("2026-11-05T12:00:00Z")==sc_timestamp("2026-11-05T13:00:00+01:00"));
 assert(sc_timestamp("2026-11-06 03:30:00+00:00")==sc_timestamp("2026-11-06T03:30:00Z"));
 assert(sc_timestamp("2026-11-06 05:26:00.000000+00:00")==sc_timestamp("2026-11-06T05:26:00Z"));
 assert(!sc_timestamp("2026-11-06 03:30:00"));
 assert(!sc_timestamp("2026-02-31T12:00:00Z"));assert(!sc_timestamp("2026-11-05T25:00:00Z"));
 cJSON *rules=sc_rules_default(),*empty=cJSON_CreateArray();assert(sc_rules_valid(rules));
 cJSON_SetValuestring(cJSON_GetObjectItem(rules,"charge_cutoff_mode"),"Standby");
 cJSON *bad=cJSON_Duplicate(rules,true);cJSON_AddStringToObject(bad,"octopus_key","forbidden");assert(!sc_rules_valid(bad));cJSON_Delete(bad);
 // A REST poll shorter than ten minutes can spend the 1,440 call daily allowance.
 cJSON *too_fast=cJSON_Duplicate(rules,true);
 cJSON_SetNumberValue(cJSON_GetObjectItem(too_fast,"foxess_seconds"),60);
 assert(!sc_rules_valid(too_fast));cJSON_Delete(too_fast);
 assert(sc_foxess_poll_seconds(rules)==SC_FOXESS_MIN_POLL_SECONDS);
 cJSON *saved_fast=cJSON_Duplicate(rules,true);
 cJSON_SetNumberValue(cJSON_GetObjectItem(saved_fast,"foxess_seconds"),60);
 assert(sc_foxess_poll_seconds(saved_fast)==SC_FOXESS_MIN_POLL_SECONDS);cJSON_Delete(saved_fast);
 cJSON *dispatch=cJSON_Parse("[{\"startDt\":\"2026-11-05T12:12:00Z\",\"endDt\":\"2026-11-05T13:02:00Z\"}]");
 assert(sc_dispatch_valid(dispatch));assert(!sc_dispatch_valid(NULL));
 time_t now=sc_timestamp("2026-11-05T12:15:00Z");
 cJSON *plan=sc_automation_plan(rules,dispatch,empty,empty,NULL,now,100);
 assert(cJSON_GetArraySize(groups(plan))==1);assert(at(plan,720)&&at(plan,809)&&!at(plan,810));assert(target(at(plan,735))==100);cJSON_Delete(plan);
 // An active Smart Dispatch wins over a discharge and Auto-Resume at a full battery.
 boolean(rules,"weekly_discharge",true);number(rules,"discharge_start",0);number(rules,"discharge_end",1439);
 plan=sc_automation_plan(rules,dispatch,empty,empty,NULL,now,100);assert(!strcmp(cJSON_GetObjectItem(at(plan,735),"workMode")->valuestring,"ForceCharge"));assert(!strcmp(cJSON_GetObjectItem(at(plan,900),"workMode")->valuestring,"ForceDischarge"));assert(target(at(plan,900))==11);cJSON_Delete(plan);
 boolean(rules,"pause_discharge_dispatch",false);plan=sc_automation_plan(rules,dispatch,empty,empty,NULL,now,100);assert(!strcmp(cJSON_GetObjectItem(at(plan,735),"workMode")->valuestring,"ForceDischarge"));cJSON_Delete(plan);boolean(rules,"pause_discharge_dispatch",true);
 boolean(rules,"weekly_discharge",false);boolean(rules,"weekly_charge",true);number(rules,"charge_start",1410);number(rules,"charge_end",330);
 now=sc_timestamp("2026-11-06T02:15:00Z");plan=sc_automation_plan(rules,empty,empty,empty,NULL,now,NAN);assert(at(plan,0)&&at(plan,329)&&at(plan,1410));assert(!at(plan,330));cJSON_Delete(plan);
 // Thursday-only overnight charging carries into Friday morning.
 number(rules,"charge_days",1<<4);plan=sc_automation_plan(rules,empty,empty,empty,NULL,now,NAN);assert(at(plan,0)&&!at(plan,1410));cJSON_Delete(plan);
 // Actual ordinary charging can end at target. Future Smart Dispatch remains protected.
 number(rules,"charge_days",127);number(rules,"target_soc",80);boolean(rules,"charge_soc_enabled",true);boolean(rules,"auto_resume",true);plan=sc_automation_plan(rules,empty,empty,empty,NULL,now,80);assert(!at(plan,135)&&at(plan,1410));cJSON_Delete(plan);
 boolean(rules,"weekly_charge",false);boolean(rules,"charge_price_enabled",true);boolean(rules,"discharge_price_enabled",true);
 cJSON *imports=cJSON_CreateArray(),*exports=cJSON_CreateArray(),*r=cJSON_CreateObject();cJSON_AddNumberToObject(r,"start",now-900);cJSON_AddNumberToObject(r,"end",now+900);cJSON_AddNumberToObject(r,"value",-2);cJSON_AddItemToArray(imports,r);
 r=cJSON_Duplicate(r,true);cJSON_SetNumberValue(cJSON_GetObjectItem(r,"value"),40);cJSON_AddItemToArray(exports,r);
 plan=sc_automation_plan(rules,empty,imports,exports,NULL,now,NAN);assert(!strcmp(cJSON_GetObjectItem(at(plan,135),"workMode")->valuestring,"ForceDischarge"));cJSON_Delete(plan);
 boolean(rules,"discharge_overrides_charge",false);
 plan=sc_automation_plan(rules,empty,imports,exports,NULL,now,NAN);assert(!strcmp(cJSON_GetObjectItem(at(plan,135),"workMode")->valuestring,"ForceCharge"));assert(sc_plan_matches(groups(plan),groups(plan)));cJSON *different=cJSON_Duplicate(groups(plan),true);cJSON_SetNumberValue(cJSON_GetObjectItem(cJSON_GetObjectItem(cJSON_GetArrayItem(different,0),"extraParam"),"fdPwr"),1000);assert(!sc_plan_matches(groups(plan),different));cJSON_Delete(different);cJSON_Delete(plan);
 // Six distinct Smart Dispatch periods cannot be represented as fully protected by five periods.
 cJSON_Delete(dispatch);dispatch=cJSON_CreateArray();for(int i=0;i<6;i++){char a[32],z[32];snprintf(a,sizeof(a),"2026-11-06T%02d:00:00Z",3+i*2);snprintf(z,sizeof(z),"2026-11-06T%02d:30:00Z",3+i*2);r=cJSON_CreateObject();cJSON_AddStringToObject(r,"startDt",a);cJSON_AddStringToObject(r,"endDt",z);cJSON_AddItemToArray(dispatch,r);}
 plan=sc_automation_plan(rules,dispatch,empty,empty,NULL,now,NAN);assert(cJSON_IsTrue(cJSON_GetObjectItem(plan,"dispatch_capacity_exceeded")));assert(cJSON_GetArraySize(groups(plan))==5);cJSON_Delete(plan);
 now=sc_timestamp("2026-10-24T12:00:00Z");plan=sc_automation_plan(rules,empty,empty,empty,NULL,now,NAN);assert(!cJSON_HasObjectItem(plan,"clock_transition_unsupported"));cJSON_Delete(plan);
 // Multi-cycle completion memory must survive falling SOC, missing telemetry and midnight.
 cJSON *latched=sc_rules_default();cJSON_SetValuestring(cJSON_GetObjectItem(latched,"charge_cutoff_mode"),"Standby");boolean(latched,"weekly_charge",true);boolean(latched,"auto_resume",true);boolean(latched,"charge_soc_enabled",true);
 sc_resume_state_t memory={0};time_t late=sc_timestamp("2026-11-05T23:45:00Z");
 plan=sc_automation_plan_stateful(latched,empty,empty,empty,NULL,late,80,&memory);assert(!at(plan,1425));assert(memory.until==sc_timestamp("2026-11-06T05:30:00Z"));cJSON_Delete(plan);
 plan=sc_automation_plan_stateful(latched,empty,empty,empty,NULL,now=sc_timestamp("2026-11-06T02:00:00Z"),79,&memory);assert(!at(plan,120)&&at(plan,1410));cJSON_Delete(plan);
 plan=sc_automation_plan_stateful(latched,empty,empty,empty,NULL,now+60,NAN,&memory);assert(!at(plan,121));cJSON_Delete(plan);
 cJSON *overlap=cJSON_Parse("[{\"startDt\":\"2026-11-06T02:00:00Z\",\"endDt\":\"2026-11-06T02:30:00Z\"}]");
 plan=sc_automation_plan_stateful(latched,overlap,empty,empty,NULL,now,100,&memory);assert(at(plan,120)&&target(at(plan,120))==100&&!at(plan,180));cJSON_Delete(plan);cJSON_Delete(overlap);
 plan=sc_automation_plan_stateful(latched,empty,empty,empty,NULL,sc_timestamp("2026-11-06T23:45:00Z"),79,&memory);assert(at(plan,1425)&&memory.source==0);cJSON_Delete(plan);
 // Price completion is source-specific and ends at the original price block boundary.
 boolean(latched,"weekly_charge",false);boolean(latched,"charge_price_enabled",true);
 plan=sc_automation_plan_stateful(latched,empty,imports,empty,NULL,now=sc_timestamp("2026-11-06T02:15:00Z"),80,&memory);assert(!at(plan,135)&&memory.source==1);cJSON_Delete(plan);
 plan=sc_automation_plan_stateful(latched,empty,imports,empty,NULL,now+60,79,&memory);assert(!at(plan,136));cJSON_Delete(plan);
 // A full battery during Smart Dispatch must not create ordinary completion memory.
 memory=(sc_resume_state_t){0};boolean(latched,"weekly_charge",true);
 overlap=cJSON_Parse("[{\"startDt\":\"2026-11-06T02:00:00Z\",\"endDt\":\"2026-11-06T02:30:00Z\"}]");
 plan=sc_automation_plan_stateful(latched,overlap,empty,empty,NULL,now,100,&memory);assert(memory.source==0&&at(plan,135));cJSON_Delete(plan);cJSON_Delete(overlap);
 // Spring and autumn transitions retain civil weekly hours without a 24-hour write blackout.
 boolean(latched,"auto_resume",false);boolean(latched,"charge_price_enabled",false);
 const char *dates[]={"2026-03-28T23:45:00Z","2026-03-29T00:30:00Z","2026-03-29T01:30:00Z","2026-10-24T22:45:00Z","2026-10-25T00:30:00Z","2026-10-25T01:30:00Z"};
 for(unsigned i=0;i<sizeof(dates)/sizeof(*dates);i++){plan=sc_automation_plan(latched,empty,empty,empty,NULL,sc_timestamp(dates[i]),40);assert(plan&&at(plan,0)&&at(plan,329)&&at(plan,1410)&&!at(plan,330));assert(!cJSON_HasObjectItem(plan,"clock_transition_unsupported"));cJSON_Delete(plan);}
 // A dispatch spanning the repeated hour maps to that hour, never an all-day charge.
 overlap=cJSON_Parse("[{\"startDt\":\"2026-10-25T00:30:00Z\",\"endDt\":\"2026-10-25T01:30:00Z\"}]");boolean(latched,"weekly_charge",false);
 plan=sc_automation_plan(latched,overlap,empty,empty,NULL,sc_timestamp("2026-10-25T00:00:00Z"),40);assert(at(plan,60)&&at(plan,119)&&!at(plan,120)&&!at(plan,600));cJSON_Delete(plan);cJSON_Delete(overlap);
 // Ambiguous weekly start selects the first occurrence, as JavaScript Date does.
 boolean(latched,"weekly_charge",true);number(latched,"charge_start",90);number(latched,"charge_end",150);
 plan=sc_automation_plan(latched,empty,empty,empty,NULL,sc_timestamp("2026-10-25T00:40:00Z"),40);assert(at(plan,100));cJSON_Delete(plan);cJSON_Delete(latched);
 // Allocation failure must never turn a required Smart Dispatch into an empty or incomplete schedule.
 cJSON *protected=cJSON_Parse("[{\"startDt\":\"2026-11-06T12:12:00Z\",\"endDt\":\"2026-11-06T13:02:00Z\"}]");now=sc_timestamp("2026-11-06T12:15:00Z");
 for(fail_at=1;fail_at<300;fail_at++){allocation_index=0;cJSON_Hooks hooks={fault_malloc,fault_free};cJSON_InitHooks(&hooks);cJSON *candidate=sc_automation_plan(rules,protected,empty,empty,NULL,now,NAN);cJSON_InitHooks(NULL);if(candidate){assert(at(candidate,735)&&target(at(candidate,735))==100);cJSON_Delete(candidate);}}
 cJSON_Delete(protected);
 cJSON_Delete(imports);cJSON_Delete(exports);cJSON_Delete(rules);cJSON_Delete(empty);cJSON_Delete(dispatch);
 puts("Automation policy passed: active outward rounding, overnight weekdays, dispatch priority, SOC resume, import/export rules, capacity, readback parameters stateful source completion, and UK spring/autumn clock transitions.");
}
