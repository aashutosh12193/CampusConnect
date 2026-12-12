# CampusConnect

A student campus portal with notices, events, lost & found, study materials, and complaints.

## Tech stack
- HTML, CSS, JavaScript
- Supabase Authentication
- Supabase PostgreSQL + Row Level Security

## Setup
1. Create a Supabase project.
2. Open `supabase/schema.sql` and run it in Supabase Dashboard → SQL Editor.
3. Open `js/config.js` and replace the two placeholder values with your Supabase Project URL and Publishable key.
4. Serve the project from a local web server (for example, VS Code Live Server). Do not open `index.html` as a `file://` URL.
5. Create an account using the sign-up form. If email confirmation is enabled in Supabase, confirm your email before signing in.

## Current permissions
- Users must sign in to use the portal.
- Signed-in users can read campus posts.
- Users can create posts and can update/delete only their own posts, enforced by database Row Level Security.

## Notes
- The Supabase Publishable key is intended for browser use when Row Level Security is correctly configured.
- Never put a Supabase `service_role` or secret key in frontend code or GitHub.
- Event interest/RSVP selections are currently stored in the browser, not in the database.


## Admin and Student roles

1. Run `supabase/schema.sql` in the Supabase SQL Editor. This creates a `profiles` table, automatically assigns new accounts the `student` role, and applies database-enforced permissions. Existing accounts are backfilled as students.
2. After your own account has been created and confirmed, open `supabase/make_first_admin.sql`, replace both occurrences of `YOUR_SIGNUP_EMAIL` with the exact email used for your CampusConnect account, and run it in the Supabase SQL Editor. Verify the query result shows `admin`. Keep this SQL Editor access private.
3. Sign out and sign back in to refresh your role in the website.

Students can view notices/events, submit lost-and-found posts, study resources and complaints, and manage their own permitted community posts. Students can only see their own complaints. Administrators can publish official notices/events, manage all posts, view complaints and update complaint status. Role changes are performed through the Supabase project owner's SQL Editor; the website does not let users promote themselves.

The admin assignment script is intended for the project owner only. Never place a Supabase service-role/secret key in browser code or commit it to GitHub.
