# ESP32 rolling schedule review

The examples use UK local time and a daily charge window from 23:30 to 05:30.
The charging power and SOC come from the saved rules.
Midnight appears as 24:00 in the plan. FoxESS receives 23:59 for that ending boundary.

## Normal day

| Time | Mode | Source |
| --- | --- | --- |
| 00:00–05:30 | Force Charge | Weekly charge rule from the previous evening |
| 05:30–23:30 | Self-Use | Explicit daytime period |
| 23:30–24:00 | Force Charge | Weekly charge rule |

## New Smart Dispatch during the day

At 09:45, Octopus reports 12:11–12:53 and 16:08–16:49.
The ESP32 rounds the start down and the end up to a half-hour boundary.

| Time | Mode | Position at 09:45 |
| --- | --- | --- |
| 00:00–05:30 | Force Charge | Elapsed today |
| 05:30–12:00 | Self-Use | First write position |
| 12:00–13:00 | Force Charge · Smart Dispatch | Second write position |
| 13:00–16:00 | Self-Use | Third write position |
| 16:00–17:00 | Force Charge · Smart Dispatch | Fourth write position |
| 17:00–23:30 | Self-Use | Fifth write position |
| 23:30–24:00 | Force Charge | Queued |

At 12:00, the first daytime period ends.
The ESP32 uses its position to preload 23:30–24:00.
Each written period needs a fresh matching FoxESS REST response for confirmation.

## Smart Dispatch across midnight

Octopus reports 22:45–00:35.
The rounded Smart Dispatch is 22:30–01:00.
This example sets the dispatch SOC to 90% and the weekly SOC to 100%.
Different SOC targets keep the adjacent charge periods separate.

| Day | Time | Mode | Source |
| --- | --- | --- | --- |
| First day | 00:00–05:30 | Force Charge | Weekly charge rule |
| First day | 05:30–22:30 | Self-Use | Explicit daytime period |
| First day | 22:30–24:00 | Force Charge | Smart Dispatch |
| Second day | 00:00–01:00 | Force Charge | Continuation of Smart Dispatch |
| Second day | 01:00–05:30 | Force Charge | Weekly charge rule |
| Second day | 05:30–23:30 | Self-Use | Explicit daytime period |
| Second day | 23:30–24:00 | Force Charge | Weekly charge rule |

The ESP32 can preload 00:00–01:00 and 01:00–05:30 before midnight.
It uses those clock times only after they have passed on the first day.
After midnight, the ESP32 removes elapsed periods and fills the available positions.

## Review in the dashboard

1. Open **Automations**.
2. Select **Rolling 24-hour schedule**.
3. Set the **Weekly charge schedule** to the required UK times and days.
4. Save the rules.
5. Open **Schedules**.

Pause blocks schedule writes and keeps the plan available when valid dispatch data is available.
The plan shows queued and confirmed periods.
The stored schedule below the plan comes from FoxESS.
Confirmation applies to schedule programming. Telemetry shows battery power.

The existing power setting applies.
In **Automations**, use **After charging cut-off** to select Backup or Standby.
When FoxESS reports Backup support, Backup keeps the charge period active until its scheduled end.
When the worker uses Standby, the Auto-Resume setting applies.
The ESP32 needs network access to refill the queue.
