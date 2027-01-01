//
// Date: 11/26/2017
// Author(s): Spicer Matthews (spicer@options.cafe)
// Copyright: 2017 Cloudmanic Labs, LLC. All rights reserved.
//
// This is a wrapper class for our object store or choice. (ie. AWS S3)

package object

import (
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"app.skyclerk.com/backend/library/files"
	env "github.com/jpfuentes2/go-env"
	minio "github.com/minio/minio-go"
)

//
// Start up the config.
//
func init() {
	// Only load .env file if we're not in a test environment. The flags of "go test" do not exist yet
	// when this runs, so they cannot tell.
	if !testing.Testing() {
		// Get the path to the .env file relative to this source file
		_, b, _, _ := runtime.Caller(0)
		basepath := filepath.Dir(b)
		envPath := filepath.Join(basepath, "..", "..", "..", ".env")
		env.ReadEnv(envPath)
	}
}

// useTLS says whether the object store is reached over HTTPS. It is, unless OBJECT_INSECURE is
// "true", which a store that runs on the same machine as the server needs.
func useTLS() bool {
	return os.Getenv("OBJECT_INSECURE") != "true"
}

// newClient returns a client for the object store named by the OBJECT_* settings.
func newClient() (*minio.Client, error) {
	return minio.New(os.Getenv("OBJECT_ENDPOINT"), os.Getenv("OBJECT_ACCESS_KEY_ID"), os.Getenv("OBJECT_SECRET_ACCESS_KEY"), useTLS())
}

//
// ListObjects - List files at object store.
//
func ListObjects(prefix string) ([]minio.ObjectInfo, error) {
	var objects []minio.ObjectInfo

	// New returns an Amazon S3 compatible client object. API compatibility (v2 or v4)
	// is automatically determined based on the Endpoint value.
	s3Client, err := newClient()

	if err != nil {
		return objects, err
	}

	// Create a done channel to control 'ListObjects' go routine.
	doneCh := make(chan struct{})

	// Indicate to our routine to exit cleanly upon return.
	defer close(doneCh)

	// List all objects from a bucket-name with a matching prefix.
	// Returns: https://github.com/minio/minio-go/blob/368f6da0bdf6d5bb6fbcbf6afdb626e711bab6df/api-datatypes.go#L34
	for object := range s3Client.ListObjects(os.Getenv("OBJECT_BUCKET"), prefix, true, doneCh) {

		if object.Err != nil {
			return objects, err
		}
		objects = append(objects, object)

	}

	// Return a happy array of objects
	return objects, nil
}

//
// UploadObject - Upload to object store.
//
func UploadObject(filePath string, storePath string) error {
	// New returns an Amazon S3 compatible client object.
	minioClient, err := newClient()

	if err != nil {
		return err
	}

	// Get the file type
	fileType, _, err := files.FileContentTypeWithError(filePath)

	if err != nil {
		return err
	}

	// Upload file.
	_, err = minioClient.FPutObject(os.Getenv("OBJECT_BUCKET"), storePath, filePath, minio.PutObjectOptions{
		ContentType: fileType,
	})

	if err != nil {
		return err
	}

	// Return happy
	return nil
}

//
// DownloadObject - Download an object to our cache directory.
//
func DownloadObject(objectPath string) (string, error) {
	// Set the cache dir.
	cacheDir := os.Getenv("CACHE_DIR") + "/object-store/" + filepath.Dir(objectPath) + "/"

	// Make a directory to download.
	if _, err := os.Stat(cacheDir); os.IsNotExist(err) {
		os.MkdirAll(cacheDir, 0755)
	}

	// New returns an Amazon S3 compatible client object. API compatibility (v2 or v4)
	// is automatically determined based on the Endpoint value.
	s3Client, err := newClient()

	if err != nil {
		return "", err
	}

	object, err := s3Client.GetObject(os.Getenv("OBJECT_BUCKET"), objectPath, minio.GetObjectOptions{})

	if err != nil {
		return "", err
	}

	defer object.Close()

	// Copy file to local local location.
	localPath := cacheDir + filepath.Base(objectPath)
	localFile, err := os.Create(localPath)

	if err != nil {
		return "", err
	}

	size, err := io.Copy(localFile, object)

	if closeErr := localFile.Close(); err == nil {
		err = closeErr
	}

	if err == nil {
		err = checkSize(object, size)
	}

	// The caller gets no path to clean up after an error, and half a file is of no use.
	if err != nil {
		os.Remove(localPath)
		return "", err
	}

	// Return happy.
	return localPath, nil
}

//
// checkSize returns an error when fewer bytes arrived than the object has. The library takes a connection that
// breaks off for the end of the file.
//
func checkSize(object *minio.Object, size int64) error {
	info, err := object.Stat()

	if err != nil {
		return err
	}

	// It is -1 when the store does not say it.
	if info.Size >= 0 && size != info.Size {
		return fmt.Errorf("the download stopped after %d of %d bytes", size, info.Size)
	}

	return nil
}

/* End File */
