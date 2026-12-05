import { useServerConfig } from "@/lib/server-config";
import { YV_BIBLES } from "@/lib/youversion";

export function serverHasYouversion(
  youversion: boolean | null,
  readable: number[] = YV_BIBLES.map((b) => b.id),
) {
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
    readable: youversion === true ? new Set(readable) : youversion === false ? null : undefined,
  });
}
