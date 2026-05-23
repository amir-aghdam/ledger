const KEY = "apiSecret";
export const getSecret = () => sessionStorage.getItem(KEY) || "";
export const setSecret = (v) => sessionStorage.setItem(KEY, (v || "").trim());
export const clearSecret = () => sessionStorage.removeItem(KEY);
