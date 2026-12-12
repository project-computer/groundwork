#ifndef VETCARE_FFI_H
#define VETCARE_FFI_H

#ifdef __cplusplus
extern "C" {
#endif

/* Static core version ("0.3.0"). Do not free. */
const char *vetcare_version(void);

/* Validates clinic-document JSON text. NULL when valid, otherwise an
   owned error message (free with vetcare_free_string). */
char *vetcare_validate_clinic_document(const char *json);

/* Opens the on-device store under data_dir and returns an opaque engine
   handle (NULL on failure). */
void *vetcare_engine_open(const char *data_dir);

/* Releases an engine handle. NULL is a no-op. */
void vetcare_engine_close(void *handle);

/* Dispatches one method with a JSON payload; returns the JSON reply
   ({"ok":true,"value":...} / {"ok":false,"error":"..."}), free with
   vetcare_free_string. Methods are documented in vetcare-ffi/src/lib.rs. */
char *vetcare_engine_call(void *handle, const char *method, const char *payload_json);

/* Releases a string returned by this ABI. NULL is a no-op. */
void vetcare_free_string(char *text);

#ifdef __cplusplus
}
#endif

#endif /* VETCARE_FFI_H */
