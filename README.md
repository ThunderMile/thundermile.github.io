# Mile Huang’s portfolio

[Home](https://thundermile-portfolio.thundermile.workers.dev/) shows Mile’s player card and shared activity. [Experience](experience/) features the UW–Madison LOCI microscope visualization. [Projects](projects/) includes the microscope visualization and the Personal Planner Agent prototype.

The homepage uses plain HTML, CSS and JavaScript. It reads public activity from a Cloudflare Worker. Discord supplies the current game title and icon, and authenticated Apple Watch workout events take priority. Write credentials belong in Cloudflare secrets, the iPhone Keychain and any legacy private Shortcuts that still send requests directly.

The [setup guide](backend/SETUP.md) covers local preview, tests, Cloudflare deployment and the existing workout automations. The microscope project is documented in the [WideField Assembly repository](https://github.com/uw-loci/WideFieldAssembly). DM Sans uses the [SIL Open Font License](assets/fonts/OFL.txt).
