# Wedding planner

A private planning page: a timeline of the events, the details of each moment, comments and photos on every item, and a page per event. Everything on it can be edited on the page. It sits behind one shared name and password.

This repo is public, so **no event details, photos or passwords belong in it**. Text, comments and photos are saved in a private Vercel Blob store, and the login lives in Vercel's settings.

## Putting it online

It is a second Vercel project on this same repo. The invitation keeps its own project and isn't touched.

1. Merge this folder to `main` first, so Vercel can find it.
2. In Vercel, choose **Create New**, then **Project**, and import this repo again. Name it `wedding-planner`. Next to **Root Directory** choose **Edit** and pick `planner`. Leave the build settings alone; `vercel.json` has them.
3. Under **Environment Variables** add these two, then deploy:
   - `PLANNER_USERNAME`: the shared name
   - `PLANNER_PASSWORD`: the shared password. Use one you use nowhere else.
4. In the project's **Storage** tab, create a **Blob** store. Set access to **Private** and the region to **Mumbai (bom1)**. Neither can be changed later. Connect it to this project for Production.
5. In **Deployments**, redeploy the latest one. New settings and storage only reach a new deployment.
6. In **Settings**, then **Domains**, add the subdomain, such as `plan.yourdomain.com`. Where your domain's DNS is managed, add the record Vercel shows: type `CNAME`, name `plan`, value as shown (each project has its own). With no domain of your own, skip this and use the `vercel.app` address the project already has.
7. Open the page and sign in. Choose **Start from the example** for a general flow, or load a plan file of your own.

To change the login, edit the two variables and redeploy. That signs everyone out.

## Good to know

- **Photos are copies.** Each picture is shrunk on the phone to at most 2,000 pixels a side, so keep the originals. iPhone HEIC photos are turned into JPEG.
- **Everyone with the login can change everything.** There are no separate accounts, so a comment shows when it was written but not by whom. A removed photo or comment can't be brought back.
- **The text editor** uses the marks people know from WhatsApp: `*bold*`, and lines that start with `- ` for a list. Web addresses become links.
- **Removing a moment** moves its photos and comments to the event it belonged to.
- **Loading a newer plan file** only replaces text nobody has changed on the page. Your edits, added or removed moments, order, comments and photos stay.
- **Free limits.** Vercel's free plan includes 1 GB of Blob storage and 2,000 writes a month across your whole account, and going over locks Blob for 30 days. An edit or comment is one write and a photo is three. The page stops at 1,900 writes in 30 days, with photos stopping at 1,520 (about 500 photos) so there is always room to write, and at 900 MB in total. On a paid plan, raise these with `PLANNER_SAVES_PER_30_DAYS` and `PLANNER_PHOTOS_TOTAL_MB`.
- **The login keeps strangers out.** It is one shared password with a short pause after a wrong try, not strong security.

## The plan file

Optional. It is a quick way to bring in a whole plan at once.

```json
{
  "title": "Our plan",
  "events": [
    {
      "id": "dinner",
      "title": "Dinner",
      "date": "2030-01-31",
      "when": "7:00 PM to 10:00 PM",
      "place": "Garden",
      "accent": "#96354a",
      "look": "", "intro": "", "alert": "",
      "steps": [{ "id": "dinner-toast", "time": "8:00 PM", "title": "Toast", "what": "", "decor": "", "check": "" }],
      "notes": [{ "title": "To decide", "items": ["Who speaks"] }]
    }
  ]
}
```

Only `id` and `title` are required. Keep an `id` the same between versions so its edits, comments and photos stay with it.

## Running it on a computer

```bash
npm install
PLANNER_USERNAME=me PLANNER_PASSWORD=anything npm run dev
```

Photos go to `planner/.local` instead of Vercel. `npm test` runs the tests.

HEIC photos are opened with [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0), copied in at build time and loaded only when needed.
