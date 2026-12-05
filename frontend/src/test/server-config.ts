import { useServerConfig } from "@/lib/server-config";

export function serverHasYouversion(youversion: boolean | null) {
  useServerConfig.setState({
    config:
      youversion === null
        ? null
        : {
            signin: "local",
            liveChannel: "local",
            supabaseUrl: "",
            supabasePublishableKey: "",
            providers: [],
            youversion,
          },
  });
}
