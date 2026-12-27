# Wedding planner

A private planning page: a timeline of the events, the details of each moment, photos on every item, and a page per event. It sits behind one shared name and password.

This repo is public, so **no event details, photos or passwords belong in it**. The text comes from a plan file you load after signing in, photos go to a private Vercel Blob store, and the login lives in Vercel's settings.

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
7. Open the page, sign in, and choose the plan file.

To change the login, edit the two variables and redeploy. That signs everyone out.

## Good to know

- **Photos are copies.** Each picture is shrunk on the phone to at most 2,000 pixels a side, so keep the originals. iPhone HEIC photos are turned into JPEG.
- **Everyone with the login can add and remove photos.** A removed photo can't be brought back.
- **Loading a newer plan file** replaces the text. Photos stay with the item whose `id` they were added to; if that `id` is gone they show at the end of the timeline.
- **Free limits.** Vercel's free plan includes 1 GB of Blob storage and 2,000 uploads a month across your whole account, and going over locks Blob for 30 days. A photo uses three uploads, so the page stops at 500 photos in 30 days and 900 MB in total. On a paid plan, raise these with `PLANNER_PHOTOS_PER_30_DAYS` and `PLANNER_PHOTOS_TOTAL_MB`.
- **The login keeps strangers out.** It is one shared password with a short pause after a wrong try, not strong security.

## The plan file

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

Only `id` and `title` are required. Keep an `id` the same between versions so its photos stay with it.

## Running it on a computer

```bash
npm install
PLANNER_USERNAME=me PLANNER_PASSWORD=anything npm run dev
```

Photos go to `planner/.local` instead of Vercel. `npm test` runs the tests.

HEIC photos are opened with [heic-to](https://github.com/hoppergee/heic-to) (LGPL-3.0), copied in at build time and loaded only when needed.
