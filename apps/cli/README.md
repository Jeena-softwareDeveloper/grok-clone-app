# Jeenora Desk CLI

Chat with your [Jeenora Desk](https://jeenora.com) bots and delegate tasks from a terminal or script.

## Install

Requires Node.js 24 or later.

```sh
npm install --global @rakazo/cli
```

## Connect to Jeenora Desk

In Jeenora Desk, open **Settings → API keys** and create a key. Run `jeenora login`
and enter your Jeenora Desk server URL and API key when prompted.

```sh
jeenora login
jeenora bots
```

## Chat and delegate tasks

Use a bot's exact name or the ID shown by `jeenora bots`. The examples use a bot
named `Research`.

```sh
jeenora chat Research "Summarize this week's release notes"
jeenora task create Research "Compare these three vendors and report back"
jeenora task get TASK_ID
jeenora task wait TASK_ID
jeenora task send TASK_ID "Include pricing in the comparison"
```

Replace `TASK_ID` with the ID printed by `jeenora task create`. Add `--wait` to
`task create` or `task send` to wait in the same command. Add `--json` to bot,
chat, or task commands for machine-readable output. For scripts, set
`JEENORA_URL` and `JEENORA_API_KEY` to override the saved login.

Run `jeenora --help` for command options. See the
[Jeenora Desk API documentation](https://github.com/Jeena-softwareDeveloper/grok-clone-app/blob/main/docs/bot-api.md)
for more on authentication, tasks, and callbacks.
