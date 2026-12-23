// All-pairs nearest neighbours, off the main thread. Reference ranking
// (compareTo) is linear and stays on the page so it is ready at once.
import { neighbors } from "./collection.js";

onmessage = ({ data }) => postMessage(neighbors(data));
