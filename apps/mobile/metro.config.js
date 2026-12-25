const path = require("node:path");
const { getSentryExpoConfig } = require("@sentry/react-native/metro");
const { resolveTypeScriptSource } = require("./metro-resolver");

const projectRoot = __dirname;
const communityMenuShim = path.resolve(projectRoot, "components/native/community-menu.tsx");
const config = getSentryExpoConfig(projectRoot);
// Translation catalogs are `.po` files that Lingui compiles as they load; every other file goes
// through Sentry's transformer as before.
process.env.JEENORA_UPSTREAM_BABEL_TRANSFORMER = config.transformer.babelTransformerPath;
config.transformer.babelTransformerPath = require.resolve("./metro-transformer");
config.transformer.getTransformOptions = async () => ({
  transform: {
    experimentalImportSupport: false,
    inlineRequires: true,
  },
});
config.resolver.sourceExts = [...config.resolver.sourceExts, "po"];
const defaultResolveRequest = config.resolver.resolveRequest;
const pinnedReact = new Set(["react", "react/jsx-runtime", "react/jsx-dev-runtime"]);

function resolveFromApp(moduleName) {
  return require.resolve(moduleName, { paths: [projectRoot] });
}

config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (
    moduleName === "@expo/ui/community/menu" &&
    (!context.originModulePath || path.resolve(context.originModulePath) !== communityMenuShim)
  ) {
    return { type: "sourceFile", filePath: communityMenuShim };
  }
  const isReactNativePin =
    platform !== "web" && (moduleName === "react-native" || moduleName.startsWith("react-native/"));
  if (pinnedReact.has(moduleName) || isReactNativePin) {
    try {
      return { type: "sourceFile", filePath: resolveFromApp(moduleName) };
    } catch {
      // Fall through to Metro if this exact subpath is not in the app tree.
    }
  }
  if (defaultResolveRequest) {
    return resolveTypeScriptSource(context, moduleName, platform, defaultResolveRequest);
  }
  return resolveTypeScriptSource(context, moduleName, platform, context.resolveRequest);
};

module.exports = config;
