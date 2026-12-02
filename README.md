# Mile Huang’s portfolio

[Home](https://thundermile.dev/) shows Mile’s player card and shared activity. [Experience](experience/) covers the UW–Madison LOCI microscope and work at Quantumera AI. [Projects](projects/) includes the Personal Planner Agent, Classnote Live, and game development. The site also runs on [GitHub Pages](https://thundermile.github.io/), and the [Cloudflare preview](https://thundermile-portfolio-preview.thundermile.workers.dev/) includes the Arts layout.

The homepage uses plain HTML, CSS and JavaScript. It reads public activity from a Cloudflare Worker. Discord supplies the current game title and icon, and authenticated Apple Watch workout events take priority. Write credentials belong in Cloudflare secrets, the iPhone Keychain and any legacy private Shortcuts that still send requests directly.

The [setup guide](backend/SETUP.md) covers local preview, tests, Cloudflare deployment and the existing workout automations. The microscope project is documented in the [WideField Assembly repository](https://github.com/uw-loci/WideFieldAssembly). DM Sans uses the [SIL Open Font License](assets/fonts/OFL.txt).
