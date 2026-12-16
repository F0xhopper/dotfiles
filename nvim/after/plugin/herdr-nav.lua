-- vim-herdr-navigation — Neovim side
--
-- Seamless <C-h/j/k/l> navigation between Neovim splits and herdr panes: move
-- between Neovim splits, and at a split edge hand off to herdr so focus crosses
-- into the neighbouring herdr pane, in the herdr TUI or the Herdr desktop app.
-- When not inside herdr it falls back to tmux (if any) or plain wincmd, so a
-- tmux setup keeps working.
--
-- Everything from `local function nav` down is a verbatim copy of
-- editor/nvim.lua from the herdr plugin
-- (github.com/paulbkim-dev/vim-herdr-navigation, at the commit pinned in
-- ../../../herdr/plugins.txt), which is installed via `herdr plugin install`
-- and bound to ctrl+h/j/k/l in ~/.config/herdr/config.toml. Upstream has
-- carried the Herdr app branch (HC_TERMINAL_ID) since 7873100, so there is no
-- local addition to preserve any more; re-copy after upgrading the plugin.
-- In the app, the `nav` mod (~/.config/herdr-app/mods/nav) is what forwards
-- ctrl+h/j/k/l here while Neovim has focus.
-- It lives in after/plugin so it loads last and wins over any other
-- <C-h/j/k/l> maps. vim-tmux-navigator is no longer installed, so the tmux
-- branch below does nothing here (its pcall swallows the missing command);
-- it is kept only so the body stays a verbatim copy of upstream.

local function nav(wincmd, dir)
  local prev = vim.api.nvim_get_current_win()
  vim.cmd("wincmd " .. wincmd)
  if vim.api.nvim_get_current_win() ~= prev then
    return -- moved within Neovim
  end
  -- At a split edge: cross into the surrounding multiplexer.
  if vim.env.HERDR_PANE_ID and vim.env.HERDR_PANE_ID ~= "" then
    local herdr = vim.env.HERDR_BIN_PATH
    if herdr == nil or herdr == "" then
      herdr = "herdr"
    end
    -- Target this pane explicitly: `--current` resolves to the server's
    -- globally focused pane, which is not necessarily the one we are in.
    vim.fn.system({ herdr, "pane", "focus", "--direction", dir, "--pane", vim.env.HERDR_PANE_ID })
  elseif vim.env.HC_TERMINAL_ID and vim.env.HC_TERMINAL_ID ~= "" then
    vim.fn.system({ "herdr-app", "do", "pane.go", "--direction", dir })
  elseif vim.env.TMUX and vim.env.TMUX ~= "" then
    local tmux = { left = "Left", down = "Down", up = "Up", right = "Right" }
    pcall(vim.cmd, "TmuxNavigate" .. tmux[dir])
  end
end

local function map(lhs, wincmd, dir, desc)
  vim.keymap.set("n", lhs, function()
    nav(wincmd, dir)
  end, { silent = true, noremap = true, desc = desc })
end

map("<C-h>", "h", "left", "Navigate left (vim/herdr)")
map("<C-j>", "j", "down", "Navigate down (vim/herdr)")
map("<C-k>", "k", "up", "Navigate up (vim/herdr)")
map("<C-l>", "l", "right", "Navigate right (vim/herdr)")
