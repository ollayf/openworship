# OpenWorship

Software for preparing worship content and presenting it on screens during a church gathering.

## Language

### Ownership

**Workspace**:
The single owner of a piece of content; either a **Personal workspace** or a **Group**.
_Avoid_: Account, library, owner

**Personal workspace**:
The workspace that belongs to one person and that only they can use.
_Avoid_: My library, private

**Group**:
A workspace shared by several people, such as a church or a band.
_Avoid_: Team, organisation, church

**Member**:
A person who belongs to a **Group** and may use its content.
_Avoid_: Collaborator, grantee

**Owner**:
The one **Member** accountable for a **Group**, who alone may delete it or hand it to someone else.

**Admin**:
A **Member** who may also invite and remove **Members** and change the **Group's** settings.
_Avoid_: Manager, moderator

### Content

**Set**:
An ordered list of **Items** prepared for one occasion and presented together.
_Avoid_: Gathering, service, plan, playlist, set list

**Item**:
A titled sequence of **Slides** of one kind: a song, a scripture passage, a media deck or a message.
_Avoid_: Deck, presentation, and "set" in phyto's sense

**Slide**:
One screenful of content within an **Item**.

**Catalogue**:
Every **Item** of one **Workspace**.
_Avoid_: Library, item list

### Presenting

**Live session**:
The period during which one **Set** is being presented, from the moment an **Operator** presents it while signed in and online until it ends.
_Avoid_: Room, broadcast, stream, "is live", "go live"

**Operator**:
The person who controls which **Slide** is showing during a **Live session**, from a computer or from a phone.
_Avoid_: Presenter, host, controller, remote

**Screen**:
A display that shows the current **Slide** of a **Live session** and controls nothing.
_Avoid_: Output, viewer, projector, room

**Projection link**:
The address a **Screen** opens to follow one **Live session**; it stops working when that session ends.
_Avoid_: Screen link, presenter link, share link, share token, slug

**Follower**:
A person reading the whole **Set** of a **Live session** on their own device, without an account and without control.
_Avoid_: Viewer, guest, phone view, musician

**Sheet link**:
The address a **Follower** opens to read the **Set** of one **Live session**, with chords; it stops working when that session ends.
_Avoid_: Set link, share link, share token, public link

### Agents

**Agent**:
A program acting for one person inside one **Workspace**, such as an AI assistant building a **Set**.
_Avoid_: Bot, AI, assistant, integration

**Agent key**:
The secret an **Agent** presents; it belongs to one person and one **Workspace**, and works until it is switched off.
_Avoid_: API key, token, password, credential

**Preview link**:
An address that shows one **Item** or one **Set** read-only for an hour, without an account.
_Avoid_: Share link, temporary link

### Environments

**Local**:
The app running on a developer's machine with its own database and test people.

**Dev**:
The deployed copy used for testing; it shares nothing with **Prod** and holds only test data.
_Avoid_: Staging, preview, test site

**Prod**:
The deployed app real people use.
_Avoid_: Live (that word belongs to **Live session**), production site

## Relationships

- A **Set** contains zero or more **Items** in order
- An **Item** contains one or more **Slides** in order
- The same **Item** may appear in many **Sets**; a change to the **Item** appears in every **Set** that uses it
- Choices that apply to one occasion only belong to the **Item's** place in that **Set**, not to the **Item**
- A **Live session** presents exactly one **Set** and has exactly one **Projection link** and one **Sheet link**
- Presenting a **Set** while signed in and online starts its **Live session**, or carries on the one already running; presenting signed out or offline shows it on this computer only
- At most one computer and one phone control a **Live session** at a time, each an **Operator**; a tablet, and a phone held sideways, count as a phone, and the latest change from either is the current **Slide**
- Leaving Present does not end a **Live session**
- A phone that leaves its remote, for another view or by disconnecting, stops being an **Operator** at once; the **Live session** keeps running and another phone may take its place without being asked
- A **Live session** ends when an **Operator** ends it, or by itself after four hours without a change of **Slide**
- Each **Live session** gets a new **Projection link** and a new **Sheet link** when it starts; both stop working when it ends, and nobody switches them on or off
- Any number of **Screens** and **Followers** may use them; a **Set** that is not being presented has no links
- A **Follower** sees the whole **Set** and which **Slide** is current; a **Screen** sees only the current **Slide**
- On a phone or tablet, the **Projection link** and the **Sheet link** each reach both views, as a **Screen** and as a **Follower**; from either, only a person allowed to present the **Set** reaches control, after signing in
- Nothing reached through a **Projection link** or a **Sheet link** can change anything
- Every **Set** and every **Item** belongs to exactly one **Workspace**; a **Workspace's** **Items** are its **Catalogue**
- A person has exactly one **Personal workspace** and may be a **Member** of many **Groups**
- A **Group** has exactly one **Owner**, any number of **Admins**, and every **Member** may edit, delete and present its content
- Content used in a second **Workspace** is a separate copy owned by that workspace
- An **Agent key** gives an **Agent** what its person may do in that one **Workspace**, and never more
- An **Agent** may create, change and delete **Items** and **Sets**; it may not present, upload pictures, or change **Members** or settings
- An **Agent key** is switched off for good by its person, by the **Group's** **Owner**, or when its person stops being an **Owner** or **Admin** of that **Group**
- What an **Agent** deletes goes to Recently deleted, like anything else
- What an **Agent** changes can be undone for 30 days by the key's person or the **Group's** **Owner**
- A change reaches **Prod** only after it has run on **Dev**

## Flagged ambiguities

- "Set" means the opposite of what it meant in phyto. phyto's "set" (one song or passage) is an **Item** here; phyto's "gathering" (the list for an occasion) is a **Set** here. Code and data ported from phyto must be renamed, not copied by name.

- In phyto a set belonged to a person and reached groups through grants and individuals through shares, so one set lived in several places. Resolved: content has one owning **Workspace**; there are no grants and no per-person edit shares.
