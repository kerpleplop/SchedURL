# SchedURL
Open (and optionally close) specific URLs on a daily schedule. 

## Features
- Add a URL + daily open time (24-hour format).
- Optional daily close time that closes the tab opened by that schedule.
- Multiple schedules can fire at the same time without conflict.
- Enable/disable, edit, or delete schedules from the extension popup.
- Tabs open active (as apposed to in the background) so that they are able to auto-play audio. Otherwise, audio will not automatically play until the tab is made active (clicked on). 
- DST-safe: alarms are recomputed for the next local wall-clock time after each fire (no 24h drift).


## How it works
background.js stores schedules in browser.storage.local and manages browser.alarms. There you have it! 

#### When an alarm fires:
- Open: creates a background tab for the schedule’s URL and remembers the tab ID.
- Close (if configured): tries to close that remembered tab ID. If the user already closed it, the code just cleans up the mapping.
- A tabs.onRemoved listener cleans up stale tab IDs if you close a tab manually.
- The popup files (popup.html & popup.js) lets you add, edit, toggle, and delete schedules and shows the live list.


New additions...suggested change.
