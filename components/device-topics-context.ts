import { createContext } from "react"
import type { DeviceTopic } from "@/lib/device-topics"

// The topics the project's device supplies itself (lib/device-topics.ts), to
// tell which of the project's it does not. Through a context, as adding a topic is
// (components/topic-adder-context.ts).
export const DeviceTopicsContext = createContext<readonly DeviceTopic[]>([])
