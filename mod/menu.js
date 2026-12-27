// The right-click menu of a note. Herdr opens this mod a second time, as a popup with props { menu: { path } }.
import { div } from "gpui-kit";
import { v_flex } from "gpui-base";
import { closeOverlay, openOverlay, props, theme } from "herdr";
import { title } from "./lib/state.js";

export const openMenu = (path) => openOverlay({ mod: "working-note", kind: "popup", width: 200, props: { menu: { path } } });

export class Menu {
  constructor(cx) {
    this.handle = cx.focus_handle();
    this.handle.focus();
  }

  copy(cx) {
    const { menu, overlay } = props();
    cx.write_to_clipboard(menu.path);
    closeOverlay(overlay);
  }

  render() {
    const t = theme(), { menu, overlay } = props();
    return v_flex().id("wn-menu").track_focus(this.handle).w_full().p(5).bg(t.popover).text_size(12.8).text_color(t.foreground)
      .on_key_down((e, cx) => { if (e.key === "enter") this.copy(cx); else if (e.key === "escape") closeOverlay(overlay); })
      .child(div().px(8).pt(3).pb(4).text_size(11).text_color(t.muted).truncate().child(title(menu.path)))
      .child(div().id("wn-copy").px(8).py(6).rounded(7).cursor_pointer().bg(t.selected).child("Copy path").on_click((_e, cx) => this.copy(cx)));
  }
}
