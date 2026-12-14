NARU VPN FILE HUB — PAGE NAVIGATION + AUTH FIX

Included:
- Separate Configs, Saved, Inbox and Profile pages using the fixed bottom navigation.
- No side menu or drawer.
- Fixed fatal JavaScript startup guard: the redesigned HTML has no legacy login-form element.
- Guarded optional administrator sign-in controls so they cannot crash member authentication.
- Shared Supabase client/session handling for sign-in, sign-up, profile and gated downloads.
- Clear sign-in errors, loading states, email-confirmation guidance and password-reset request.
- Header reflects whether a user is signed in.
- Existing country/app/network filters, bookmarks, download history and notification page retained.

INSTALL:
1. Back up the GitHub repository.
2. Replace index.html and app.js with the files in this ZIP.
3. Keep existing manifest, icons, service worker and other assets.
4. Commit to GitHub Pages and wait for deployment.

SUPABASE AUTH SETTINGS:
1. Open Authentication > URL Configuration in the existing Supabase project.
2. Set Site URL to:
   https://kuraichironaruhigure-bit.github.io
3. Add this Redirect URL:
   https://kuraichironaruhigure-bit.github.io/Naru-higure-tech-vpnfiles-/*
4. In Authentication > Providers > Email, enable Email if you want email/password accounts.
5. If Confirm email is enabled, users must click the confirmation email before signing in.
6. Test by creating a new account with an email you control, confirm it if prompted, then sign in.

IMPORTANT:
- No one can guarantee a live login without testing against the actual Supabase project's Auth settings and a real account.
- This package has been statically checked; it has not been deployed or live-authenticated.
- Never put a Supabase service-role key in the website. The public publishable key is intended for browser use.
- The uploaded screen recording shows the website interface, not a verified HA Tunnel connection. No fake VPN-connected advertisement video is included. Supply an actual HA Tunnel screen recording to use as that ad.
