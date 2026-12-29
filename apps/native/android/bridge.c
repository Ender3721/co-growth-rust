#include <jni.h>
#include <string.h>
#include "co_growth.h"

JNIEXPORT jstring JNICALL Java_cn_cogrowth_local_MainActivity_startLocal(
    JNIEnv *env, jclass cls, jstring directory) {
    (void)cls;
    if (!directory) return NULL;
    const char *path = (*env)->GetStringUTFChars(env, directory, NULL);
    if (!path) return NULL;
    char entry[CG_LOCAL_URL_BYTES] = {0};
    int ok = cg_local_entry(path, entry, sizeof(entry));
    (*env)->ReleaseStringUTFChars(env, directory, path);
    return ok ? (*env)->NewStringUTF(env, entry) : NULL;
}

JNIEXPORT jboolean JNICALL Java_cn_cogrowth_local_MainActivity_allowExternal(
    JNIEnv *env, jclass cls, jstring value) {
    (void)cls;
    if (!value) return JNI_FALSE;
    const char *url = (*env)->GetStringUTFChars(env, value, NULL);
    if (!url) return JNI_FALSE;
    int permitted = cg_local_external(url);
    (*env)->ReleaseStringUTFChars(env, value, url);
    return permitted ? JNI_TRUE : JNI_FALSE;
}

JNIEXPORT jboolean JNICALL Java_cn_cogrowth_local_MainActivity_offerFile(
    JNIEnv *env, jclass cls, jbyteArray encoded, jint descriptor) {
    (void)cls;
    if (!encoded || descriptor < 0) return JNI_FALSE;
    // GetStringUTFChars emits modified UTF-8. Java supplies regular UTF-8
    // bytes so a document name can include supplementary characters.
    jsize size = (*env)->GetArrayLength(env, encoded);
    if (size < 1 || size > 1024) return JNI_FALSE;
    char text[1025] = {0};
    (*env)->GetByteArrayRegion(env, encoded, 0, size, (jbyte *)text);
    if ((*env)->ExceptionCheck(env) || memchr(text, 0, size)) return JNI_FALSE;
    return cg_local_offer(text, descriptor) ? JNI_TRUE : JNI_FALSE;
}
