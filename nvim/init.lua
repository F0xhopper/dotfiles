-- bootstrap lazy.nvim, LazyVim and your plugins
require("config.lazy")
local highlight_groups = {
  "Normal",
  "NormalNC",
  "NormalFloat",
  "FloatBorder",
  "Pmenu",
  "SignColumn",
}

-- autoread and its checktime autocmd live in lua/config/options.lua.

for _, group in ipairs(highlight_groups) do
  vim.api.nvim_set_hl(0, group, { bg = "none" })
end
