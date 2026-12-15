package main

import (
	"embed"
	"log"
	"os"
	"path/filepath"

	"github.com/wailsapp/wails/v3/pkg/application"
)

var appVersion = "0.1.0"

//go:embed all:dist
var assets embed.FS

//go:embed src/assets/icon.png
var appIcon []byte

func main() {
	CleanupOldBinary()
	service, err := newService()
	if err != nil {
		log.Fatal(err)
	}
	windowsOptions := application.WindowsOptions{
		WebviewUserDataPath:   filepath.Join(service.dir, "webview"),
		AdditionalBrowserArgs: []string{"--disable-pinch", "--overscroll-history-navigation=0"},
	}
	if os.Getenv("SOONOTES_TEST_MODE") == "1" {
		windowsOptions.AdditionalBrowserArgs = append(windowsOptions.AdditionalBrowserArgs, "--remote-debugging-port=9237")
	}
	app := application.New(application.Options{
		Name: "Soonotes", Description: "Handwritten study notes, thoughtfully laid out.",
		Icon:     appIcon,
		Services: []application.Service{application.NewService(service)},
		Windows:  windowsOptions,
		Assets:   application.AssetOptions{Handler: application.BundledAssetFileServer(assets)},
	})
	service.app = app
	app.Window.NewWithOptions(application.WebviewWindowOptions{
		Title:                      "Soonotes",
		Width:                      1150,
		Height:                     780,
		MinWidth:                   950,
		MinHeight:                  650,
		URL:                        "/",
		BackgroundColour:           application.NewRGB(243, 243, 243),
		Windows:                    application.WindowsWindow{Theme: application.Light},
		Hidden:                     os.Getenv("SOONOTES_TEST_MODE") == "1",
		ZoomControlEnabled:         false,
		DefaultContextMenuDisabled: true,
	})
	if err := app.Run(); err != nil {
		log.Fatal(err)
	}
}
