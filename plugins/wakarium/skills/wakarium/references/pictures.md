# Pictures for proper names

A viewer recognizes a face, a building or a logo faster than a name in a box. So look for a picture for **every** proper name in the plan: people, places, buildings, works, products, tools, organizations. Tie each one to the scenes where the narration talks about it.

`audit.names` lists the names. First read the script and the source once more and add what is missing, such as names written in kana or kanji, and people the source quotes. Then settle each name: put the `id` of its picture in `image`, or the reason for having none in `why`. The tools do not draw or render while a name has neither. They also stop when a scene names something that has a picture but does not use it: add the scene to the picture's `scene_ids`, or give the reason in `skip` of that name.

| The name | What to do |
|---|---|
| A product, tool, language, framework or company | Use its official logo (see [Logos](#people-and-logos)), also when the viewer knows it well: that is when a logo is recognized at once |
| A person, place, building or work the narration talks about | Look for a picture |
| Mentioned once in passing, or a general technical term | A picture is optional. Write the reason in `why` |

「見る人がよく知っている」 is not a reason to leave a picture out.

Once a picture is in the film, use it every time the narration names that subject, not only the first time. List all those scenes in `scene_ids`. A face that turns back into a plain figure looks like a different person. `print-design.ts` lists, under 「名前が出るのに使わない場面」, the scenes that name the subject without its picture. It matches `name` up to the first bracket, so put there the word the narration uses. Add those scenes, or tell the user why the picture stays out.

## The author's own icon

When the source is an article or a post and the user narrates it as its author ("I"), look for the author's icon on the page or in the site's API, and put it in the list. Draw it wherever the figure stands for "I".

- Use it only if the user is that author. If someone else wrote the source, the icon is a private person's picture without terms of use: do not use it.
- In `images`, write `私（筆者）` in `name`, `自作（筆者本人のアイコン）` in `license`, the profile page in `page`, and `この動画の語り手で、元の記事の筆者本人` in `public_role`. `credit` may be `null`.
- If other people are in the icon, crop to the author's face.
- It goes through the same approval as every other picture.

## Private by default

Wakarium films are made to understand something, so take it that the user watches the film alone or shows it to people close to them, such as family, friends or their own team. Treat it as published only when the user says so.

| The film is | Pictures you may use |
|---|---|
| For the user or people close to them (the default) | Any picture that shows the subject well, also without stated terms, such as a frame of a talk or a speaker page. If its terms do not allow publishing, write `非公開に限る` in `license`, and the source in `credit` |
| Published (a public page or repository, a video site, a client, an event) | Only pictures whose terms allow it, as below |

The checker and `render.ts` list the `非公開に限る` pictures each time, so that they are replaced if the film is published later. They do not stop the work.

## Where to look

For a film that will be published, use sources that state the terms of use on the page of the picture itself:

- Wikimedia Commons
- Public collections of museums, libraries and government bodies
- Press or brand material that the owner of the subject offers for this kind of use

A search engine showing a picture says nothing about its terms. Open the page. Check in its description that it shows the right subject, since another person, building or product may have the same name.

Take the newest picture you can use, above all for people, whose looks change. Do not stop at the first hit: search two or more places, and compare the dates when the pictures were taken.

- Write the year it was taken in `shows`, so that the user sees it in the list. If it is more than about five years old, also plan a label with the year on the screen, such as 「写真は2018年」.
- For a living person who is still active, prefer a picture from the last 10 years. If there is only an older one, you may use it with the year on the screen. For someone who has died or retired, the age does not matter.
- If a newer picture exists but its terms do not fit a published film, tell the user it exists, and why the older one is on the list.
- Someone who uploads another person's talk or photo again cannot give a license for it. Trust the terms only when the uploader made the picture or holds the rights.

While looking, you may open pages and previews. **Do not put a picture into the film before the user approves the list.** If the user has told you to decide such things yourself, record those words as the approval, go on, and show the list when you hand over. Get the file size from the page or from the site's API.

## Fill in the list

Add each picture to `images` in `design.json` ([format](design-format.md)). `file` and `bytes` are the name it will have and the size of the file you will download. `credit` is the line shown on screen: write what the license asks for, normally title, author, license and source. The film draws it at the bottom right of every scene in `scene_ids`, in at most 60 characters per scene. Run the checker before you show the list, so that the user approves the line that will appear.

Check that the terms fit this video:

| Term | Meaning for a video |
|---|---|
| NC | No commercial use. Do not use it in a video for a company, or one that earns money |
| ND | No changes. `Photo` shows it whole, without cropping. If the license or the owner does not allow it inside a video, do not use it |
| SA | Adaptations must carry the same license. Tell the user, and prefer another picture |
| No terms found | Not for a published film. For a private one, write `非公開に限る` |

## People and logos

- **People:** only public figures, in their public role, or the user as the narrator. Write that role in `public_role`. Never show any other private person.
- Do not change a face, a body or what the person is doing. Do not combine the picture with another one. Only cropping and resizing are allowed, and the crop must not change what seems to be happening.
- Do not place words next to a person as if they had said them, unless the fact table has the quotation and its source.
- **Logos:** take the file from the owner's own site or repository, not from a logo collection. Look there for the version made for the background you draw on (light or dark), and keep its shape and colors. `Photo` takes PNG, JPEG or WebP, so turn an SVG into a PNG with a transparent background. If the logo contains the name, do not write the name next to it. Read the owner's brand guidelines, put that page in `page`, and follow it. If they ask for permission that you do not have, or say nothing about videos, the logo is for a private film only: write `非公開に限る`. Do not make it look as if the company recommends or works with the video.

## When there is no usable picture

Show a card with the name, or a simple drawing of your own, and tell the user which names were replaced. Never draw a lookalike face and present it as the person.
