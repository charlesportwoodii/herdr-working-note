// Gives the mod stand-ins for Herdr's own modules.
import { registerHooks } from "node:module";
const stand = new URL("./herdr.mjs", import.meta.url).href;
registerHooks({ resolve: (name, context, next) => (["herdr", "gpui-kit", "gpui-base", "fs/promises"].includes(name) && context.parentURL?.includes("/mod/") ? { url: stand, shortCircuit: true } : next(name, context)) });
