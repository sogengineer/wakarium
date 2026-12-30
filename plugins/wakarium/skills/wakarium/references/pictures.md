# Pictures for proper names

A picture is worth adding when the viewer hears a name and needs to see the thing to follow the story. Look for proper names in the plan: people, places, buildings, works, products, organizations. Tie each one to the scenes where the narration talks about it.

Leave out names the viewer knows well (`meta.audience`), and names that are only mentioned. Most films need none, or one or two.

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

- **People:** only public figures, in their public role. Write that role in `public_role`. Never show a private person.
- Do not change a face, a body or what the person is doing. Do not combine the picture with another one. Only cropping and resizing are allowed, and the crop must not change what seems to be happening.
- Do not place words next to a person as if they had said them, unless the fact table has the quotation and its source.
- **Logos:** read the owner's brand guidelines first, put that page in `page`, and follow it. Do not make it look as if the company recommends or works with the video.

## When there is no usable picture

Show a card with the name, or a simple drawing of your own, and tell the user which names were replaced. Never draw a lookalike face and present it as the person.
