import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

describe("Catalyst-Mobile Android Safe Area & Navigation Layout", () => {
  const rootDir = path.resolve(__dirname, "../../..");

  it("configures viewport interactive-widget and theme-color in index.html", () => {
    const htmlPath = path.join(rootDir, "index.html");
    const htmlContent = fs.readFileSync(htmlPath, "utf-8");

    expect(htmlContent).toContain("interactive-widget=resizes-content");
    expect(htmlContent).toContain('name="theme-color" content="#000000"');
    expect(htmlContent).toContain("viewport-fit=cover");
  });

  it("defines safe-top and safe-bottom utility classes in src/index.css", () => {
    const cssPath = path.join(rootDir, "src/index.css");
    const cssContent = fs.readFileSync(cssPath, "utf-8");

    expect(cssContent).toContain(".safe-bottom");
    expect(cssContent).toContain("padding-bottom: max(0.5rem, env(safe-area-inset-bottom, 0px));");
    expect(cssContent).toContain(".safe-top");
    expect(cssContent).toContain("padding-top: max(0.75rem, env(safe-area-inset-top, 0px));");
  });

  it("configures black status bar and navigation bar in Android themes.xml and values-night/themes.xml", () => {
    const themePath = path.join(
      rootDir,
      "src-tauri/gen/android/app/src/main/res/values/themes.xml"
    );
    const nightThemePath = path.join(
      rootDir,
      "src-tauri/gen/android/app/src/main/res/values-night/themes.xml"
    );

    const themeContent = fs.readFileSync(themePath, "utf-8");
    const nightThemeContent = fs.readFileSync(nightThemePath, "utf-8");

    for (const content of [themeContent, nightThemeContent]) {
      expect(content).toContain('<item name="android:statusBarColor">@android:color/black</item>');
      expect(content).toContain('<item name="android:navigationBarColor">@android:color/black</item>');
      expect(content).toContain('<item name="android:windowLayoutInDisplayCutoutMode" tools:targetApi="p">default</item>');
    }
  });

  it("configures WindowInsets listener and system bar controllers in MainActivity.kt", () => {
    const activityPath = path.join(
      rootDir,
      "src-tauri/gen/android/app/src/main/java/com/localflux/app/MainActivity.kt"
    );
    const activityContent = fs.readFileSync(activityPath, "utf-8");

    expect(activityContent).toContain("ViewCompat.setOnApplyWindowInsetsListener(findViewById(android.R.id.content))");
    expect(activityContent).toContain("WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout()");
    expect(activityContent).toContain("v.setPadding(bars.left, bars.top, bars.right, bars.bottom)");
    expect(activityContent).toContain("private fun configureSystemBars()");
    expect(activityContent).toContain("controller.isAppearanceLightStatusBars = false");
    expect(activityContent).toContain("controller.isAppearanceLightNavigationBars = false");
    expect(activityContent).toContain("WindowCompat.setDecorFitsSystemWindows(window, false)");
  });
});
