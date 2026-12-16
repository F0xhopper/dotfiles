-- Claude Code <-> Neovim bridge (the same protocol as the VS Code extension).
-- Neovim runs the IDE server; a `claude` in any Herdr pane or terminal started
-- under the same folder connects with /ide. Claude then sees the current file
-- and selection, and its edits open here as diffs to accept or deny.
--
-- Written out rather than taken from LazyVim's ai.claudecode extra, whose
-- <leader>aa collides with CopilotChat's toggle.
return {
  "coder/claudecode.nvim",
  dependencies = { "folke/snacks.nvim" },
  event = "VeryLazy", -- start the server with Neovim, so /ide always finds it
  opts = {
    -- Claude lives in its own Herdr pane, not in a Neovim split.
    terminal = { provider = "none" },
  },
  keys = {
    { "<leader>ab", "<cmd>ClaudeCodeAdd %<cr>", desc = "Claude: add buffer" },
    { "<leader>as", "<cmd>ClaudeCodeSend<cr>", mode = "v", desc = "Claude: send selection" },
    { "<leader>ay", "<cmd>ClaudeCodeDiffAccept<cr>", desc = "Claude: accept diff" },
    { "<leader>an", "<cmd>ClaudeCodeDiffDeny<cr>", desc = "Claude: deny diff" },
    { "<leader>aS", "<cmd>ClaudeCodeStatus<cr>", desc = "Claude: server status" },
  },
}
