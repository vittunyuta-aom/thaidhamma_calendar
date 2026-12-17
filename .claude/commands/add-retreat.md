Help the user add one or more retreat entries to the calendar.

Events live in `dhamma_events.json` (an array, loaded via fetch). Each entry:
```json
{ "start": "YYYY-MM-DD", "end": "YYYY-MM-DD", "location": "สถานที่", "course": "รหัส+หลักสูตร",
  "url": "https://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=...&Itemid=39",
  "type": "...", "gender": "...", "age": "..." }
```

Steps:
1. Ask the user for: start date, end date, location, course name, and the registration URL.
   Prefer `node tools/sync-courses.js` when the course is on thaidhamma.net / Dhammatapoda — the
   websites are the source of truth and the tool fills everything in.
2. Insert the new entry into `dhamma_events.json` in date order. Reuse an existing `location` and
   course category string verbatim (a new spelling creates a new venue/filter entry).
3. `url` must be exactly one of the two official shapes — anything else is dropped by the page and
   is an ERROR in the validator:
   `https://www.thaidhamma.net/index.php?option=com_thaidhamma&task=coursedetail&id=<number>&Itemid=39`
   or `https://course.dhammatapoda.org/course/detail/<CODE>` — or `""` when there is none yet.
4. To mark a course cancelled, keep its name and add `"cancelled_on": "YYYY-MM-DD"` (the day it was
   found); never delete it.
5. Run `node tools/check-data.js` (0 errors; the day-count checksum catches wrong end dates) and show
   the user the added entry.

Notes:
- The calendar uses `start`, `end`, `location` (shown as venue), `course`, and `url`. Each course
  row in the day popover links to `url`.
- `allVenues`, `allCourses`, and venue colors are derived automatically. A new location auto-gets a
  color from the `palette` array in index.html (the validator warns when venues outnumber colours).

After adding, set `DATA_UPDATED` in `index.html` to today's date so the header's "อัปเดตข้อมูล" date stays current,
then run `node tools/csp.js --write` (DATA_UPDATED is inside the script the CSP allows by hash).
