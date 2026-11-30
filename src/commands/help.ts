export function helpCommand(): string {
	return [
		"**NI Bot - commands**",
		"",
		"• `/help` - show this message",
		"• `/flutter` - run the Flutter version check now",
		"• `/ementa` - a ementa de hoje (Cantina FEUP + Bar de Minas)",
		"• `/schedule` - create a neet event _(coming soon)_",
	].join("\n");
}
