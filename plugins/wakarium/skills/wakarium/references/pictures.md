# Pictures for proper names

A picture is worth adding when the viewer hears a name and needs to see the thing to follow the story. Look for proper names in the plan: people, places, buildings, works, products, organizations. Tie each one to the scenes where the narration talks about it.

Leave out names the viewer knows well (`meta.audience`), and names that are only mentioned. Most films need none, or one or two.

Once a picture is in the film, use it every time the narration names that subject, not only the first time. List all those scenes in `scene_ids`. A face that turns back into a plain figure looks like a different person. `print-design.ts` lists, under 「名前が出るのに使わない場面」, the scenes that name the subject without its picture. It matches `name` up to the first bracket, so put there the word the narration uses. Add those scenes, or tell the user why the picture stays out.

## The author's own icon

When the source is an article or a post and the user narrates it as its author ("I"), look for the author's icon on the page or in the site's API, and put it in the list. Draw it wherever the figure stands for "I".

- Use it only if the user is that author. If someone else wrote the source, the icon is a private person's picture without terms of use: do not use it.
- In `images`, write `私（筆者）` in `name`, `自作（筆者本人のアイコン）` in `license`, the profile page in `page`, and `この動画の語り手で、元の記事の筆者本人` in `public_role`. `credit` may be `null`.
- If other people are in the icon, crop to the author's face.
- It goes through the same approval as every other picture.

## Where to look

Use only sources that state the terms of use on the page of the picture itself:

- Wikimedia Commons
- Public collections of museums, libraries and government bodies
- Press or brand material that the owner of the subject offers for this kind of use

Do not use a picture just because a search engine shows it, or one whose terms you cannot find. Open the page. Check in its description that it shows the right subject, since another person, building or product may have the same name.

While looking, read pages only. **Do not download any picture before the user approves the list.** Get the file size from the page or from the site's API.

## Fill in the list

Add each picture to `images` in `design.json` ([format](design-format.md)). `file` and `bytes` are the name it will have and the size of the file you will download. `credit` is the line shown on screen: write what the license asks for, normally title, author, license and source. The film draws it at the bottom right of every scene in `scene_ids`, in at most 60 characters per scene. Run the checker before you show the list, so that the user approves the line that will appear.

Check that the terms fit this video:

| Term | Meaning for a video |
|---|---|
| NC | No commercial use. Do not use it in a video for a company, or one that earns money |
| ND | No changes. `Photo` shows it whole, without cropping. If the license or the owner does not allow it inside a video, do not use it |
| SA | Adaptations must carry the same license. Tell the user, and prefer another picture |
| No terms found | Do not use it |

## People and logos

- **People:** only public figures, in their public role, or the user as the narrator. Write that role in `public_role`. Never show any other private person.
- Do not change a face, a body or what the person is doing. Do not combine the picture with another one. Only cropping and resizing are allowed, and the crop must not change what seems to be happening.
- Do not place words next to a person as if they had said them, unless the fact table has the quotation and its source.
- **Logos:** read the owner's brand guidelines first, put that page in `page`, and follow it. Do not make it look as if the company recommends or works with the video.

## When there is no usable picture

Show a card with the name, or a simple drawing of your own, and tell the user which names were replaced. Never draw a lookalike face and present it as the person.
